"use client";

import React from "react";
import { useStudio } from "../../context/StudioContext";
import { LiveMicStudio } from "../../components/LiveMicStudio";

export default function TunerPage() {
  const { mockMode } = useStudio();

  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      <LiveMicStudio mockMode={mockMode} />
    </div>
  );
}
