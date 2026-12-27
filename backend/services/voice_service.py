def voice_answer(question: str, language: str, city_name: str, simulation_state: dict) -> tuple[str, str]:
    lowered = question.lower()
    if "signal" in lowered or "countdown" in lowered:
        direction = simulation_state.get("activeDirection", "North")
        remaining = simulation_state.get("remainingTime", 20)
        phase = simulation_state.get("signalPhase", "green")
        answer = f"The {direction} signal at Hazratganj is {phase} with {remaining} seconds remaining."
        if language.startswith("hi"):
            answer = f"हज़रतगंज में {direction} सिग्नल {phase} है और {remaining} सेकंड शेष हैं।"
        return answer, "hi-IN" if language.startswith("hi") else "en-IN"
    if "ambulance" in lowered:
        return ("ऐम्बुलेंस आपातकालीन प्राथमिकता सक्रिय है।" if language.startswith("hi") else "Ambulance emergency priority is active."), "hi-IN" if language.startswith("hi") else "en-IN"
    if "traffic" in lowered or "road" in lowered:
        answer = f"{city_name} traffic conditions are currently available in the live traffic map."
        if language.startswith("hi"):
            answer = f"{city_name} में ट्रैफ़िक की स्थिति लाइव ट्रैफ़िक मैप में उपलब्ध है।"
        return answer, "hi-IN" if language.startswith("hi") else "en-IN"
    answer = f"I can help with traffic signals, roads and emergency response in {city_name}."
    if language.startswith("hi"):
        answer = f"मैं {city_name} में ट्रैफ़िक सिग्नल, सड़क और आपातकालीन प्रतिक्रिया में मदद कर सकता हूँ।"
    return answer, "hi-IN" if language.startswith("hi") else "en-IN"
