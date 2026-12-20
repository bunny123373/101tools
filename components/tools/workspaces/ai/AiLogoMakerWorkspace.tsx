"use client";

import * as React from "react";
import { getTool } from "@/lib/tools/registry";
import AiImageWorkspace from "./AiImageWorkspace";
import { MissingTool } from "./MissingTool";
import { SIZE_CHOICES, type AiControl } from "./controls";

const tool = getTool("ai-logo-maker");

const LOGO_STYLE_CHOICES = [
  { value: "minimalist", label: "Minimalist" },
  { value: "flat-vector", label: "Flat vector" },
  { value: "line-art", label: "Line art" },
  { value: "3d-render", label: "3D emblem" },
  { value: "isometric", label: "Isometric" },
  { value: "abstract-gradient", label: "Gradient mark" },
] as const;

const CONTROLS: readonly AiControl[] = [
  {
    kind: "ratio",
    key: "size",
    label: "Canvas ratio",
    default: "1024x1024",
    options: SIZE_CHOICES.slice(0, 3),
  },
  {
    kind: "style",
    key: "style",
    label: "Logo style",
    default: "minimalist",
    options: LOGO_STYLE_CHOICES,
  },
  {
    kind: "slider",
    key: "creativity",
    label: "Creativity",
    default: 0.45,
    hint: "Lower keeps geometric brand marks crisp and iconic.",
  },
];

export default function AiLogoMakerWorkspace() {
  if (!tool) return <MissingTool id="ai-logo-maker" />;
  return (
    <AiImageWorkspace
      tool={tool}
      kind="generate"
      task="logo-maker"
      options={CONTROLS}
      promptLabel="Brand name, industry & mark idea"
      promptPlaceholder="e.g. 'Northstar Audio' — minimal geometric compass star combined with a soundwave, monochrome navy on clean white background…"
    />
  );
}
