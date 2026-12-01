const MEDIA_ERROR_MESSAGES: Record<number, string> = {
  1: "Pemutaran audio dibatalkan.",
  2: "Gagal membaca sumber data audio (MEDIA_ERR_NETWORK).",
  3: "Codec atau format audio tidak didukung untuk didekode (MEDIA_ERR_DECODE).",
  4: "Format atau sumber audio tidak didukung oleh browser (MEDIA_ERR_SRC_NOT_SUPPORTED).",
};

/**
 * Formats an HTMLMediaElement MediaError into a user-readable message.
 */
export function formatMediaErrorMessage(mediaError: MediaError | null): string {
  const base =
    (mediaError && MEDIA_ERROR_MESSAGES[mediaError.code]) ||
    "Gagal memuat atau mendekode file audio.";
  return mediaError?.message ? `${base} (${mediaError.message})` : base;
}
