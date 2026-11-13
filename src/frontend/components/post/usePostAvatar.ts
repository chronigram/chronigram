import { useState } from "react";

import type { MediaView } from "@/backend/modules/media/model";
import { useSetAvatar } from "@/frontend/api/users/mutation/useSetAvatar";

export function usePostAvatar(media: MediaView[]) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [croppingMedia, setCroppingMedia] = useState<MediaView | null>(null);

  const setAvatar = useSetAvatar();
  const imageMedia = media.filter(item => item.kind !== "video");

  function requestAvatar() {
    const first = imageMedia[0];
    if (imageMedia.length === 1 && first) {
      setCroppingMedia(first);
    } else if (imageMedia.length > 1) {
      setPickerOpen(true);
    }
  }

  function handleSelectMedia(selected: MediaView) {
    setPickerOpen(false);
    setCroppingMedia(selected);
  }

  function dismissPicker() {
    setPickerOpen(false);
  }

  async function handleApply(file: File) {
    await setAvatar.mutateAsync(file);
    setCroppingMedia(null);
  }

  function dismissCrop() {
    setCroppingMedia(null);
  }

  return {
    pickerOpen,
    croppingMedia,
    requestAvatar,
    handleSelectMedia,
    dismissPicker,
    handleApply,
    dismissCrop
  };
}
