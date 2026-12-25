/**
 * How far something is, as a slim bar in the app's colors (DESIGN.md) instead of the browser's own,
 * which is green in some and blue in others. Each engine names the parts of <progress> its own way:
 * Chromium and WebKit have a track and a value, Firefox only the value on the element itself. With
 * forced colors every background turns into the page's, so the bar gets an edge and its value keeps
 * the system's highlight color.
 */
import { cn } from "../lib/cn.ts";

const track =
  "block h-1.5 w-full appearance-none overflow-hidden rounded-full border-0 bg-border forced-colors:border forced-colors:border-[CanvasText]";
const webkit =
  "[&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-bar]:bg-border [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-primary forced-colors:[&::-webkit-progress-value]:bg-[Highlight] forced-colors:[&::-webkit-progress-value]:forced-color-adjust-none";
const firefox =
  "[&::-moz-progress-bar]:rounded-full [&::-moz-progress-bar]:bg-primary forced-colors:[&::-moz-progress-bar]:bg-[Highlight] forced-colors:[&::-moz-progress-bar]:forced-color-adjust-none";

export type ProgressProps = { value: number; max: number; label: string };

export const Progress = (props: ProgressProps) => (
  <progress
    class={cn(track, webkit, firefox)}
    max={props.max}
    value={props.value}
    aria-label={props.label}
  />
);
