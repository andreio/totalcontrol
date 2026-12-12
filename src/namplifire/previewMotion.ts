// Silent recordings from the editor's simulated pedal. Load/play only visible previews;
// keep the still image until playback starts, and respect reduced motion by default.
export function initPreviewMotion() {
  const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
  const toggle = document.querySelector<HTMLButtonElement>("#preview-motion")!;
  const dialogImage = document.querySelector<HTMLImageElement>("#dialog-image")!;
  const dialogVideo = document.querySelector<HTMLVideoElement>("#dialog-video")!;
  let paused = preference.matches;
  let explicitChoice = false;
  let modal = false;
  const states = new Map<HTMLButtonElement, { video: HTMLVideoElement; image: HTMLImageElement; visible: boolean; url: string }>();
  const clip = (image: HTMLImageElement) => image.src.replace(/\.webp(?:\?.*)?$/, ".mp4");
  const play = (video: HTMLVideoElement) => { void video.play().catch(() => { /* Keep the poster when autoplay is unavailable. */ }); };
  function sync() {
    toggle.textContent = paused ? "Play previews" : "Pause previews";
    toggle.setAttribute("aria-label", paused ? "Play animated editor previews" : "Pause animated editor previews");
    for (const { video, visible, url } of states.values()) {
      if (paused || modal || document.hidden || !visible) video.pause();
      else {
        if (!video.getAttribute("src")) video.src = url;
        play(video);
      }
    }
    if (modal) {
      if (paused || document.hidden) dialogVideo.pause();
      else if (!dialogVideo.hidden) play(dialogVideo);
    }
  }
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const state = states.get(entry.target as HTMLButtonElement);
      if (state) state.visible = entry.isIntersecting;
    }
    sync();
  }, { threshold: 0.1 });
  for (const button of document.querySelectorAll<HTMLButtonElement>("[data-zoom]")) {
    const image = button.querySelector("img")!;
    const video = document.createElement("video");
    video.className = "preview-video";
    video.muted = true;
    video.loop = true;
    video.playsInline = true;
    video.preload = "none";
    video.setAttribute("aria-hidden", "true");
    video.disablePictureInPicture = true;
    video.addEventListener("playing", () => { video.dataset.ready = "true"; });
    video.addEventListener("error", () => { delete video.dataset.ready; });
    states.set(button, { video, image, visible: false, url: clip(image) });
    button.append(video);
    observer.observe(button);
  }
  toggle.hidden = false;
  toggle.addEventListener("click", () => { explicitChoice = true; paused = !paused; sync(); });
  preference.addEventListener("change", () => {
    if (explicitChoice) return;
    paused = preference.matches;
    if (paused) {
      for (const { video } of states.values()) delete video.dataset.ready;
      dialogVideo.hidden = true;
      dialogImage.hidden = false;
    }
    sync();
  });
  document.addEventListener("visibilitychange", sync);
  sync();
  return {
    update(button: HTMLButtonElement) {
      const state = states.get(button);
      if (!state) return;
      const url = clip(state.image);
      if (url === state.url) return;
      state.url = url;
      state.video.pause();
      state.video.removeAttribute("src");
      delete state.video.dataset.ready;
      state.video.load();
      sync();
    },
    open(button: HTMLButtonElement) {
      const state = states.get(button)!;
      modal = true;
      dialogVideo.hidden = paused;
      dialogImage.hidden = !paused;
      if (!paused) {
        dialogVideo.poster = state.image.src;
        dialogVideo.src = state.url;
        dialogVideo.muted = true;
        dialogVideo.load();
      }
      sync();
    },
    close() {
      modal = false;
      dialogVideo.pause();
      dialogVideo.removeAttribute("src");
      dialogVideo.load();
      dialogVideo.hidden = true;
      dialogImage.hidden = false;
      sync();
    },
  };
}
