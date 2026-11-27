$ErrorActionPreference = 'Stop'
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$AudioDir = Join-Path $ProjectRoot 'assets\audio'
New-Item -ItemType Directory -Force -Path $AudioDir | Out-Null

function CommonsFileUrl([string]$FileName) {
  return 'https://commons.wikimedia.org/wiki/Special:Redirect/file/' + [System.Uri]::EscapeDataString($FileName)
}

$Tracks = @(
  @{ Name = '브람스 · 헝가리 무곡 4번'; FileName = 'Hungarian Dance No. 4 Brahms US Air Force Bands.ogg'; File = 'classical-hungarian-dance-no4.ogg' },
  @{ Name = '바흐 · G선상의 아리아'; FileName = 'Air.ogg'; File = 'classical-bach-air.ogg' },
  @{ Name = '홀스트 · 제1모음곡 행진곡'; FileName = 'Holst First Suite March.ogg'; File = 'classical-holst-first-suite-march.ogg' },
  @{ Name = '요한 슈트라우스 1세 · 라데츠키 행진곡'; FileName = 'Radetzky March.ogg'; File = 'classical-radetzky-march.ogg' },
  @{ Name = '프로코피예프 · 행진곡 Op. 99'; FileName = 'PROKOFIEV March, Opus 99 - "The President''s Own" U.S. Marine Band.opus'; File = 'classical-prokofiev-march-op99.opus' },
  @{ Name = '수자 · 엘 카피탄'; FileName = 'El Capitan - United States Marine Band.ogg'; File = 'classical-el-capitan.ogg' },
  @{ Name = '오펜바흐 · 주느비에브 드 브라방 갈롭'; FileName = 'Galop from Genevieve de Brabant - transcribed by J. R. Bourgeois - U.S. Marine Band.ogg'; File = 'classical-genevieve-galop.ogg' },
  @{ Name = '그리그 · 홀베르그 모음곡 전주곡'; FileName = 'Grieg''s Suite for Strings, Op. 40, "From Holberg’s Time" - I. Praeludium - Chamber Orchestra - United States Marine Band.mp3'; File = 'classical-grieg-holberg-praeludium.mp3' },
  @{ Name = '그리그 · 홀베르그 모음곡 리고동'; FileName = 'Grieg''s Suite for Strings, Op. 40, "From Holberg’s Time" - V. Rigaudon - Chamber Orchestra - United States Marine Band.mp3'; File = 'classical-grieg-holberg-rigaudon.mp3' },
  @{ Name = '헨델 · 수상음악 알라 혼파이프'; FileName = 'Handel''s Water Music - 12. Alla hornpipe - Chamber Orchestra - United States Marine Band.opus'; File = 'classical-handel-water-music-hornpipe.opus' },
  @{ Name = '모차르트 · 그랑 파르티타 피날레'; FileName = 'Mozart''s Serenade No. 10 "Grand Partita" - VII. Finale. Molto Allegro - United States Marine Band.mp3'; File = 'classical-mozart-grand-partita-finale.mp3' },
  @{ Name = '베토벤 · 교향곡 1번 미뉴에트'; FileName = 'Symphony No. 1 in C - III. Menuetto, Allegro molto e vivace - Chamber Orchestra - United States Marine Band.opus'; File = 'classical-beethoven-symphony1-menuetto.opus' },
  @{ Name = '스메타나 · 코미디언의 춤'; FileName = 'Three Dances from the Bartered Bride - III. Dance of the Comedians - U.S. Marine Band.ogg'; File = 'classical-smetana-dance-of-comedians.ogg' },
  @{ Name = '베르디 · 아이다 개선행진곡'; FileName = 'Triumphal March from Aida.ogg'; File = 'classical-aida-triumphal-march.ogg' },
  @{ Name = '베토벤 · 요르크 행진곡'; FileName = 'Yorckscher Marsch - U.S. Marine Band.ogg'; File = 'classical-beethoven-yorckscher-marsch.ogg' },
  @{ Name = '내 영웅 위기 · 베르디 진노의 날'; FileName = 'ICBSA Verdi - Messa da requiem parte 03, Dies irae.ogg'; File = 'critical-player-dies-irae.ogg' },
  @{ Name = '상대 영웅 위기 · 모차르트 라크리모사'; FileName = 'Mozart, Requiem in D minor, ''Lacrimosa'' – piano arrangement.ogg'; File = 'critical-enemy-lacrimosa.ogg' },
  @{ Name = '상대 영웅 위기 · 드보르자크 신세계로부터 4악장'; FileName = 'Antonin Dvorak - symphony no. 9 in e minor ''from the new world'', op. 95 - iv. allegro con fuoco.ogg'; File = 'critical-enemy-new-world-allegro-con-fuoco.ogg' }
)

$Failed = $false
$Completed = 0
foreach ($Track in $Tracks) {
  $Destination = Join-Path $AudioDir $Track.File
  $Temporary = "$Destination.download"
  $Url = CommonsFileUrl $Track.FileName
  Write-Host "[다운로드] $($Track.Name)"
  try {
    Remove-Item -Force -ErrorAction SilentlyContinue $Temporary
    Invoke-WebRequest -Uri $Url -OutFile $Temporary -UseBasicParsing -MaximumRedirection 8
    $Length = (Get-Item $Temporary).Length
    if ($Length -lt 100000) { throw "다운로드한 파일이 너무 작습니다: $Length bytes" }
    Move-Item -Force $Temporary $Destination
    $Completed += 1
    Write-Host "  완료: assets/audio/$($Track.File)" -ForegroundColor Green
  }
  catch {
    $Failed = $true
    Remove-Item -Force -ErrorAction SilentlyContinue $Temporary
    Write-Host "  실패: $($_.Exception.Message)" -ForegroundColor Red
  }
}

Write-Host ''
Write-Host "$Completed / $($Tracks.Count)개 클래식 음원을 저장했습니다." -ForegroundColor Cyan
if ($Failed) {
  Write-Host '일부 음원을 받지 못했습니다. 인터넷 연결과 방화벽을 확인한 뒤 다시 실행해 주세요.' -ForegroundColor Yellow
  exit 1
}
Write-Host '이제 등록된 클래식 전투곡을 인터넷 없이도 재생할 수 있습니다.' -ForegroundColor Cyan
exit 0
