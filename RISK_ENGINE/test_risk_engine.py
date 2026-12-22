from risk_engine import calculate_risk


def test_case(voice_risk, text_risk):
    result = calculate_risk(voice_risk, text_risk)

    print()
    print("=" * 50)
    print("VOICE RISK      :", result["voice_risk"])
    print("TEXT RISK       :", result["text_risk"])
    print("INTEGRATED RISK :", result["integrated_risk"])
    print("RISK LEVEL      :", result["risk_level"])
    print("VERDICT         :", result["verdict"])
    print("=" * 50)


test_case(90, 92)
test_case(10, 15)
test_case(50, 60)
test_case(90, 20)
test_case(20, 90)