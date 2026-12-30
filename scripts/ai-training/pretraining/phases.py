"""Shared stage names for the trainer and offline recovery utility."""
SCAN = "scan"
READY = "ready"
BASIC = "basic"
JOINT = "joint"
AI = "E36-A"
HUMAN = "E36-H"
STAGES = (BASIC, JOINT, AI, HUMAN)
PARENT = {JOINT: BASIC, AI: JOINT, HUMAN: JOINT}
