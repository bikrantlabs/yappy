let activeAudio: HTMLAudioElement | null = null;

export function claimAudioPlayback(audio: HTMLAudioElement) {
  if (activeAudio && activeAudio !== audio) {
    activeAudio.pause();
  }
  activeAudio = audio;
}

export function releaseAudioPlayback(audio: HTMLAudioElement) {
  if (activeAudio === audio) {
    activeAudio = null;
  }
}
