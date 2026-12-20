"use client";

import * as React from "react";
import { getTool } from "@/lib/tools/registry";
import AiImageWorkspace from "@/components/tools/workspaces/ai/AiImageWorkspace";
import { MissingTool } from "@/components/tools/workspaces/ai/MissingTool";
import { DETAIL_CHOICES, type AiControl } from "@/components/tools/workspaces/ai/controls";

const tool = getTool("photo-colorizer");

const COLORIZER_STYLE_CHOICES = [
  { value: "natural", label: "Natural" },
  { value: "warm-vintage", label: "Warm vintage" },
  { value: "vivid-modern", label: "Vivid modern" },
  { value: "editorial-photo", label: "Editorial" },
] as const;

const CONTROLS: readonly AiControl[] = [
  {
    kind: "style",
    key: "style",
    label: "Color palette style",
    default: "natural",
    options: COLORIZER_STYLE_CHOICES,
  },
  {
    kind: "segmented",
    key: "detail",
    label: "Detail",
    default: "high",
    options: DETAIL_CHOICES,
  },
  {
    kind: "slider",
    key: "creativity",
    label: "Color intensity",
    default: 0.45,
    hint: "Lower keeps historically restrained tones; higher adds richer saturation.",
  },
];

export default function PhotoColorizerWorkspace() {
  if (!tool) return <MissingTool id="photo-colorizer" />;
  return (
    <AiImageWorkspace
      tool={tool}
      kind="edit"
      task="photo-colorizer"
      options={CONTROLS}
      promptLabel="Colorization guidance"
      promptPlaceholder="e.g. Natural daylight skin tones, navy wool coat, warm brick wall, muted vintage sky…"
      dropzoneLabel="Drop a black-and-white or faded photo"
    />
  );
}
