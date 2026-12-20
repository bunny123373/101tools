"use client";

/**
 * AI Image Generator.
 *
 * Registry line:
 *   "ai-image-generator": dynamic(() => import("./ai/AiImageGeneratorWorkspace")),
 */

import * as React from "react";
import { getTool } from "@/lib/tools/registry";
import { useAppSettings } from "@/lib/user/settings";
import AiImageWorkspace from "./AiImageWorkspace";
import { MissingTool } from "./MissingTool";
import {
  DETAIL_CHOICES,
  IMAGE_TYPE_CHOICES,
  SIZE_CHOICES,
  STYLE_CHOICES,
  type AiControl,
} from "./controls";

const tool = getTool("ai-image-generator");

export default function AiImageGeneratorWorkspace() {
  const { settings, hydrated } = useAppSettings();

  const controls = React.useMemo<readonly AiControl[]>(
    () => [
      {
        kind: "ratio",
        key: "size",
        label: "Aspect ratio",
        default: settings.defaultImageSize,
        options: SIZE_CHOICES,
      },
      {
        kind: "style",
        key: "imageType",
        label: "Image type",
        default: settings.defaultImageType,
        options: IMAGE_TYPE_CHOICES,
      },
      {
        kind: "style",
        key: "style",
        label: "Visual style",
        default: settings.defaultImageStyle,
        options: STYLE_CHOICES,
      },
      {
        kind: "segmented",
        key: "detail",
        label: "Detail",
        default: settings.defaultImageDetail,
        options: DETAIL_CHOICES,
      },
      {
        kind: "slider",
        key: "creativity",
        label: "Creativity",
        default: settings.defaultImageCreativity,
        hint: "Left stays literal to your words, right lets the model interpret.",
      },
    ],
    [
      settings.defaultImageCreativity,
      settings.defaultImageDetail,
      settings.defaultImageSize,
      settings.defaultImageStyle,
      settings.defaultImageType,
    ],
  );

  if (!tool) return <MissingTool id="ai-image-generator" />;
  return (
    <AiImageWorkspace
      key={hydrated ? "hydrated" : "initial"}
      tool={tool}
      kind="generate"
      task="image-generator"
      options={controls}
      promptPlaceholder="A cluttered workbench under a single anglepoise lamp, late evening, brass tools worn smooth, deep shadows, 50 mm, shallow depth of field…"
    />
  );
}
