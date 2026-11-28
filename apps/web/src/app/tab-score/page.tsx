"use client";

import React from "react";
import { useStudio } from "../../context/StudioContext";
import { TabReaderStudio } from "../../components/TabReaderStudio";
import { useRouter } from "next/navigation";

export default function TabScorePage() {
  const { setAnalysisData, setStatusNotice } = useStudio();
  const router = useRouter();

  return (
    <div className="space-y-5">
      <TabReaderStudio
        onSendToArrangement={(tab, title) => {
          setAnalysisData((prev) => ({
            ...prev,
            metadata: { ...prev.metadata, filename: title },
            tablature: tab,
          }));
          setStatusNotice(`Imported "${title}" into Workspace Analysis`);
          router.push("/transcribe");
        }}
      />
    </div>
  );
}
