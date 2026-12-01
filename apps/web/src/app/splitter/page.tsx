"use client";

import React from "react";
import { useStudio } from "../../context/StudioContext";
import { StemSplitterStudio } from "../../components/StemSplitterStudio";
import { useRouter } from "next/navigation";

export default function SplitterPage() {
  const { uploadedFile, setStatusNotice } = useStudio();
  const router = useRouter();

  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      <StemSplitterStudio
        transcribeFile={uploadedFile}
        onSendToTabReader={(title) => {
          setStatusNotice(`Ready to transcribe isolated guitar stem: "${title}"`);
          router.push("/tab-score");
        }}
      />
    </div>
  );
}
