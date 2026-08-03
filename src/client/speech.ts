export function selectPreferredEnglishVoice(
  voices: SpeechSynthesisVoice[],
  accent: "en-US" | "en-GB"
) {
  const preferredNames =
    accent === "en-US"
      ? ["ava", "samantha", "allison", "zoe", "siri"]
      : ["serena", "daniel", "kate", "siri"];
  const matching = voices.filter((voice) => voice.lang.toLowerCase() === accent.toLowerCase());
  return matching.sort((left, right) => score(right) - score(left))[0] || null;

  function score(voice: SpeechSynthesisVoice) {
    const name = voice.name.toLowerCase();
    const preferredIndex = preferredNames.findIndex((preferred) => name.includes(preferred));
    return (preferredIndex < 0 ? 0 : 100 - preferredIndex * 5) + (voice.localService ? 10 : 0);
  }
}

export function speakEnglishWord(word: string, accent: "en-US" | "en-GB" = "en-US") {
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(word);
  utterance.lang = accent;
  utterance.rate = 0.9;
  utterance.pitch = 1;
  const voice = selectPreferredEnglishVoice(window.speechSynthesis.getVoices(), accent);
  if (voice) utterance.voice = voice;
  window.speechSynthesis.speak(utterance);
}
