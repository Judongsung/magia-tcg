param(
  [int]$PreferredPort = 8080
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'

$Root = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$Loopback = [System.Net.IPAddress]::Parse('127.0.0.1')

function Get-FreePort([int]$StartPort) {
  for ($port = $StartPort; $port -le ($StartPort + 99); $port++) {
    $probe = $null
    try {
      $probe = New-Object System.Net.Sockets.TcpListener($Loopback, $port)
      $probe.Start()
      $probe.Stop()
      return $port
    } catch {
      if ($probe -ne $null) {
        try { $probe.Stop() } catch {}
      }
    }
  }
  throw 'No free local port was found.'
}

$Source = @"
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

public static class MagiaPortableStaticServer
{
    private const int MaxHeaderBytes = 65536;
    private const int MaxRequestBodyBytes = 384 * 1024 * 1024;

    private sealed class HttpRequestData
    {
        public string Method;
        public string Target;
        public Dictionary<string, string> Headers;
        public byte[] Body;
    }

    private sealed class RequestTooLargeException : Exception { }

    private static readonly Dictionary<string, string> MimeTypes = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
    {
        { ".html", "text/html; charset=utf-8" },
        { ".htm", "text/html; charset=utf-8" },
        { ".css", "text/css; charset=utf-8" },
        { ".js", "text/javascript; charset=utf-8" },
        { ".mjs", "text/javascript; charset=utf-8" },
        { ".json", "application/json; charset=utf-8" },
        { ".svg", "image/svg+xml" },
        { ".png", "image/png" },
        { ".jpg", "image/jpeg" },
        { ".jpeg", "image/jpeg" },
        { ".gif", "image/gif" },
        { ".webp", "image/webp" },
        { ".avif", "image/avif" },
        { ".ico", "image/x-icon" },
        { ".mp3", "audio/mpeg" },
        { ".ogg", "audio/ogg" },
        { ".opus", "audio/ogg" },
        { ".wav", "audio/wav" },
        { ".flac", "audio/flac" },
        { ".woff", "font/woff" },
        { ".woff2", "font/woff2" },
        { ".ttf", "font/ttf" },
        { ".otf", "font/otf" },
        { ".csv", "text/csv; charset=utf-8" },
        { ".txt", "text/plain; charset=utf-8" },
        { ".md", "text/plain; charset=utf-8" }
    };

    public static void Run(string root, int port, string url)
    {
        string normalizedRoot = Path.GetFullPath(root);
        TcpListener listener = new TcpListener(IPAddress.Loopback, port);
        listener.Start(128);
        try
        {
            try
            {
                ProcessStartInfo startInfo = new ProcessStartInfo(url);
                startInfo.UseShellExecute = true;
                Process.Start(startInfo);
            }
            catch { }

            while (true)
            {
                TcpClient client = listener.AcceptTcpClient();
                ThreadPool.QueueUserWorkItem(delegate(object state)
                {
                    HandleClient((TcpClient)state, normalizedRoot);
                }, client);
            }
        }
        finally
        {
            listener.Stop();
        }
    }

    private static void HandleClient(TcpClient client, string root)
    {
        using (client)
        {
            client.ReceiveTimeout = 45000;
            client.SendTimeout = 45000;
            try
            {
                using (NetworkStream stream = client.GetStream())
                {
                    HttpRequestData request = ReadRequest(stream);
                    if (request == null) return;
                    string method = (request.Method ?? "").ToUpperInvariant();

                    Uri target;
                    try { target = new Uri("http://127.0.0.1" + request.Target); }
                    catch
                    {
                        SendText(stream, 400, "Bad Request", "Invalid URL.");
                        return;
                    }

                    string route = target.AbsolutePath;
                    if (method == "POST")
                    {
                        HandlePackWrite(stream, root, route, request);
                        return;
                    }

                    if (method != "GET" && method != "HEAD")
                    {
                        SendHeaders(stream, 405, "Method Not Allowed", new Dictionary<string, string>
                        {
                            { "Allow", "GET, HEAD, POST" },
                            { "Content-Length", "0" },
                            { "Connection", "close" }
                        });
                        return;
                    }

                    string relativePath;
                    try { relativePath = Uri.UnescapeDataString(route).TrimStart('/'); }
                    catch
                    {
                        SendText(stream, 400, "Bad Request", "Invalid URL.");
                        return;
                    }

                    if (String.IsNullOrEmpty(relativePath)) relativePath = "index.html";
                    relativePath = relativePath.Replace('/', Path.DirectorySeparatorChar);
                    string filePath = Path.GetFullPath(Path.Combine(root, relativePath));
                    string rootPrefix = root.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar) + Path.DirectorySeparatorChar;
                    if (!filePath.StartsWith(rootPrefix, StringComparison.OrdinalIgnoreCase))
                    {
                        SendText(stream, 403, "Forbidden", "Forbidden.");
                        return;
                    }

                    if (Directory.Exists(filePath)) filePath = Path.Combine(filePath, "index.html");
                    if (!File.Exists(filePath))
                    {
                        SendText(stream, 404, "Not Found", "File not found.");
                        return;
                    }

                    FileInfo info = new FileInfo(filePath);
                    long start = 0;
                    long end = info.Length - 1;
                    int statusCode = 200;
                    string statusText = "OK";

                    string range;
                    if (request.Headers.TryGetValue("Range", out range) && range.StartsWith("bytes=", StringComparison.OrdinalIgnoreCase))
                    {
                        string[] bounds = range.Substring(6).Split('-');
                        long parsed;
                        if (bounds.Length > 0 && bounds[0].Length > 0 && Int64.TryParse(bounds[0], NumberStyles.None, CultureInfo.InvariantCulture, out parsed)) start = parsed;
                        if (bounds.Length > 1 && bounds[1].Length > 0 && Int64.TryParse(bounds[1], NumberStyles.None, CultureInfo.InvariantCulture, out parsed)) end = parsed;
                        if (start < 0 || end < start || start >= info.Length)
                        {
                            SendHeaders(stream, 416, "Range Not Satisfiable", new Dictionary<string, string>
                            {
                                { "Content-Range", "bytes */" + info.Length.ToString(CultureInfo.InvariantCulture) },
                                { "Content-Length", "0" },
                                { "Connection", "close" }
                            });
                            return;
                        }
                        if (end >= info.Length) end = info.Length - 1;
                        statusCode = 206;
                        statusText = "Partial Content";
                    }

                    long length = Math.Max(0, end - start + 1);
                    string mime;
                    if (!MimeTypes.TryGetValue(Path.GetExtension(filePath), out mime)) mime = "application/octet-stream";
                    Dictionary<string, string> responseHeaders = new Dictionary<string, string>
                    {
                        { "Content-Type", mime },
                        { "Content-Length", length.ToString(CultureInfo.InvariantCulture) },
                        { "Connection", "close" },
                        { "Cache-Control", "no-store" },
                        { "Accept-Ranges", "bytes" },
                        { "X-Content-Type-Options", "nosniff" },
                        { "X-Frame-Options", "DENY" }
                    };
                    if (statusCode == 206)
                    {
                        responseHeaders["Content-Range"] = "bytes " + start.ToString(CultureInfo.InvariantCulture) + "-" + end.ToString(CultureInfo.InvariantCulture) + "/" + info.Length.ToString(CultureInfo.InvariantCulture);
                    }
                    SendHeaders(stream, statusCode, statusText, responseHeaders);

                    if (method == "GET" && length > 0)
                    {
                        using (FileStream file = new FileStream(filePath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
                        {
                            file.Seek(start, SeekOrigin.Begin);
                            byte[] buffer = new byte[65536];
                            long remaining = length;
                            while (remaining > 0)
                            {
                                int toRead = (int)Math.Min(buffer.Length, remaining);
                                int read = file.Read(buffer, 0, toRead);
                                if (read <= 0) break;
                                stream.Write(buffer, 0, read);
                                remaining -= read;
                            }
                            stream.Flush();
                        }
                    }
                }
            }
            catch (RequestTooLargeException)
            {
                try { SendJson(client.GetStream(), 413, "Payload Too Large", "{\"ok\":false,\"error\":\"The distribution pack is too large.\"}"); } catch { }
            }
            catch
            {
                // The browser may cancel speculative requests. Those cancellations are harmless.
            }
        }
    }

    private static HttpRequestData ReadRequest(NetworkStream stream)
    {
        MemoryStream received = new MemoryStream();
        byte[] buffer = new byte[8192];
        int headerEnd = -1;
        while (headerEnd < 0)
        {
            int read = stream.Read(buffer, 0, buffer.Length);
            if (read <= 0) return null;
            received.Write(buffer, 0, read);
            if (received.Length > MaxHeaderBytes + MaxRequestBodyBytes) throw new RequestTooLargeException();
            byte[] current = received.GetBuffer();
            headerEnd = FindHeaderEnd(current, (int)received.Length);
            if (headerEnd < 0 && received.Length > MaxHeaderBytes) throw new InvalidDataException("Request headers are too large.");
        }

        byte[] all = received.ToArray();
        string headerText = Encoding.ASCII.GetString(all, 0, headerEnd);
        string[] lines = headerText.Split(new string[] { "\r\n" }, StringSplitOptions.None);
        if (lines.Length == 0) return null;
        string[] requestParts = lines[0].Split(' ');
        if (requestParts.Length < 2) throw new InvalidDataException("Bad request line.");

        Dictionary<string, string> headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        for (int i = 1; i < lines.Length; i++)
        {
            int colon = lines[i].IndexOf(':');
            if (colon > 0) headers[lines[i].Substring(0, colon).Trim()] = lines[i].Substring(colon + 1).Trim();
        }

        int contentLength = 0;
        string contentLengthText;
        if (headers.TryGetValue("Content-Length", out contentLengthText) && !Int32.TryParse(contentLengthText, NumberStyles.None, CultureInfo.InvariantCulture, out contentLength))
            throw new InvalidDataException("Invalid Content-Length.");
        if (contentLength < 0 || contentLength > MaxRequestBodyBytes) throw new RequestTooLargeException();

        byte[] body = new byte[contentLength];
        int bodyStart = headerEnd + 4;
        int initialBody = Math.Min(contentLength, all.Length - bodyStart);
        if (initialBody > 0) Buffer.BlockCopy(all, bodyStart, body, 0, initialBody);
        int offset = initialBody;
        while (offset < contentLength)
        {
            int read = stream.Read(body, offset, contentLength - offset);
            if (read <= 0) throw new EndOfStreamException("Request body ended early.");
            offset += read;
        }

        return new HttpRequestData
        {
            Method = requestParts[0],
            Target = requestParts[1],
            Headers = headers,
            Body = body
        };
    }

    private static int FindHeaderEnd(byte[] bytes, int length)
    {
        for (int i = 0; i <= length - 4; i++)
        {
            if (bytes[i] == 13 && bytes[i + 1] == 10 && bytes[i + 2] == 13 && bytes[i + 3] == 10) return i;
        }
        return -1;
    }

    private static void HandlePackWrite(Stream stream, string root, string route, HttpRequestData request)
    {
        string expectedKind;
        string collection;
        string relativePath;
        int routeLimit;
        if (route == "/api/audio-pack/music")
        {
            expectedKind = "magia-tcg-music-pack";
            collection = "slots";
            relativePath = Path.Combine("assets", "audio", "music-pack.json");
            routeLimit = 384 * 1024 * 1024;
        }
        else if (route == "/api/audio-pack/sound")
        {
            expectedKind = "magia-tcg-sound-pack";
            collection = "events";
            relativePath = Path.Combine("assets", "audio", "sound-pack.json");
            routeLimit = 144 * 1024 * 1024;
        }
        else
        {
            SendJson(stream, 404, "Not Found", "{\"ok\":false,\"error\":\"Unsupported save path.\"}");
            return;
        }

        string host;
        request.Headers.TryGetValue("Host", out host);
        string hostName = (host ?? "").Split(':')[0].Trim().ToLowerInvariant();
        if (hostName != "127.0.0.1" && hostName != "localhost")
        {
            SendJson(stream, 403, "Forbidden", "{\"ok\":false,\"error\":\"Local game access only.\"}");
            return;
        }
        string origin;
        if (request.Headers.TryGetValue("Origin", out origin) && !String.IsNullOrEmpty(origin))
        {
            string lowerOrigin = origin.ToLowerInvariant();
            if (!lowerOrigin.StartsWith("http://127.0.0.1:") && !lowerOrigin.StartsWith("http://localhost:"))
            {
                SendJson(stream, 403, "Forbidden", "{\"ok\":false,\"error\":\"Local game access only.\"}");
                return;
            }
        }
        string contentType;
        request.Headers.TryGetValue("Content-Type", out contentType);
        if (contentType == null || contentType.IndexOf("application/json", StringComparison.OrdinalIgnoreCase) < 0)
        {
            SendJson(stream, 415, "Unsupported Media Type", "{\"ok\":false,\"error\":\"JSON requests only.\"}");
            return;
        }
        if (request.Body == null || request.Body.Length == 0)
        {
            SendJson(stream, 400, "Bad Request", "{\"ok\":false,\"error\":\"Empty JSON body.\"}");
            return;
        }
        if (request.Body.Length > routeLimit)
        {
            SendJson(stream, 413, "Payload Too Large", "{\"ok\":false,\"error\":\"The distribution pack is too large.\"}");
            return;
        }

        string jsonText;
        try { jsonText = new UTF8Encoding(false, true).GetString(request.Body); }
        catch
        {
            SendJson(stream, 400, "Bad Request", "{\"ok\":false,\"error\":\"The JSON must be UTF-8.\"}");
            return;
        }
        if (!LooksLikePack(jsonText, expectedKind, collection))
        {
            SendJson(stream, 400, "Bad Request", "{\"ok\":false,\"error\":\"Invalid Magia TCG audio pack JSON.\"}");
            return;
        }

        string target = Path.GetFullPath(Path.Combine(root, relativePath));
        string rootPrefix = root.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar) + Path.DirectorySeparatorChar;
        if (!target.StartsWith(rootPrefix, StringComparison.OrdinalIgnoreCase))
        {
            SendJson(stream, 403, "Forbidden", "{\"ok\":false,\"error\":\"Forbidden path.\"}");
            return;
        }

        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(target));
            string temporary = Path.Combine(Path.GetDirectoryName(target), "." + Path.GetFileNameWithoutExtension(target) + "-" + Guid.NewGuid().ToString("N") + ".tmp");
            File.WriteAllBytes(temporary, request.Body);
            try
            {
                if (File.Exists(target))
                {
                    try { File.Replace(temporary, target, null); }
                    catch
                    {
                        File.Delete(target);
                        File.Move(temporary, target);
                    }
                }
                else File.Move(temporary, target);
            }
            finally
            {
                if (File.Exists(temporary)) File.Delete(temporary);
            }
        }
        catch (Exception error)
        {
            string escaped = JsonEscape("Failed to save the distribution pack: " + error.Message);
            SendJson(stream, 500, "Internal Server Error", "{\"ok\":false,\"error\":\"" + escaped + "\"}");
            return;
        }

        string webPath = relativePath.Replace(Path.DirectorySeparatorChar, '/');
        SendJson(stream, 200, "OK", "{\"ok\":true,\"path\":\"" + JsonEscape(webPath) + "\",\"bytes\":" + request.Body.Length.ToString(CultureInfo.InvariantCulture) + "}");
    }

    private static bool LooksLikePack(string jsonText, string expectedKind, string collection)
    {
        string trimmed = (jsonText ?? "").Trim();
        if (!trimmed.StartsWith("{") || !trimmed.EndsWith("}")) return false;
        if (!Regex.IsMatch(trimmed, "\\\"kind\\\"\\s*:\\s*\\\"" + Regex.Escape(expectedKind) + "\\\"")) return false;
        if (!Regex.IsMatch(trimmed, "\\\"schemaVersion\\\"\\s*:\\s*1(?:\\s*[,}])")) return false;
        if (!Regex.IsMatch(trimmed, "\\\"" + Regex.Escape(collection) + "\\\"\\s*:\\s*\\[")) return false;
        if (!Regex.IsMatch(trimmed, "\\\"files\\\"\\s*:\\s*\\[")) return false;
        return true;
    }

    private static string JsonEscape(string value)
    {
        return (value ?? "").Replace("\\", "\\\\").Replace("\"", "\\\"").Replace("\r", "\\r").Replace("\n", "\\n");
    }

    private static void SendJson(Stream stream, int statusCode, string statusText, string json)
    {
        byte[] bodyBytes = Encoding.UTF8.GetBytes(json);
        SendHeaders(stream, statusCode, statusText, new Dictionary<string, string>
        {
            { "Content-Type", "application/json; charset=utf-8" },
            { "Content-Length", bodyBytes.Length.ToString(CultureInfo.InvariantCulture) },
            { "Connection", "close" },
            { "Cache-Control", "no-store" },
            { "X-Content-Type-Options", "nosniff" },
            { "X-Frame-Options", "DENY" }
        });
        stream.Write(bodyBytes, 0, bodyBytes.Length);
        stream.Flush();
    }

    private static void SendText(Stream stream, int statusCode, string statusText, string body)
    {
        byte[] bodyBytes = Encoding.UTF8.GetBytes(body);
        SendHeaders(stream, statusCode, statusText, new Dictionary<string, string>
        {
            { "Content-Type", "text/plain; charset=utf-8" },
            { "Content-Length", bodyBytes.Length.ToString(CultureInfo.InvariantCulture) },
            { "Connection", "close" },
            { "Cache-Control", "no-store" }
        });
        stream.Write(bodyBytes, 0, bodyBytes.Length);
        stream.Flush();
    }

    private static void SendHeaders(Stream stream, int statusCode, string statusText, IDictionary<string, string> headers)
    {
        StringBuilder builder = new StringBuilder();
        builder.Append("HTTP/1.1 ").Append(statusCode).Append(' ').Append(statusText).Append("\r\n");
        foreach (KeyValuePair<string, string> pair in headers)
        {
            builder.Append(pair.Key).Append(": ").Append(pair.Value).Append("\r\n");
        }
        builder.Append("\r\n");
        byte[] bytes = Encoding.ASCII.GetBytes(builder.ToString());
        stream.Write(bytes, 0, bytes.Length);
    }
}
"@

try {
  Add-Type -TypeDefinition $Source -Language CSharp
} catch {
  Write-Host ''
  Write-Host 'The built-in local server could not be prepared.'
  Write-Host $_.Exception.Message
  Write-Host ''
  Write-Host 'Try running RUN_GAME.bat again, or use server.py with Python.'
  exit 1
}

$Port = Get-FreePort $PreferredPort
$Url = 'http://127.0.0.1:{0}/' -f $Port

Write-Host ''
Write-Host 'Magia TCG local server is running.'
Write-Host ('URL: {0}' -f $Url)
Write-Host 'Parallel module loading and distribution audio-pack saving are enabled.'
Write-Host 'Keep this window open while playing.'
Write-Host 'Close this window or press Ctrl+C to stop.'
Write-Host ''

[MagiaPortableStaticServer]::Run($Root, $Port, $Url)
