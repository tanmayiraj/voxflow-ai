import React from "react";

interface WaveformVisualizerProps {
  levels: number[];
  isActive: boolean;
}

export const WaveformVisualizer: React.FC<WaveformVisualizerProps> = ({
  levels,
  isActive,
}) => {
  return (
    <div
      className="flex h-16 w-full items-center justify-center gap-1 rounded-xl border border-slate-200/80 bg-slate-50/80 px-4"
      aria-label={isActive ? "Live microphone audio waveform" : "Idle audio waveform"}
      role="img"
    >
      {levels.map((level, index) => {
        const clamped = Math.max(0.08, Math.min(1, level));
        const heightPercent = isActive ? Math.round(clamped * 100) : 14;
        return (
          <span
            key={index}
            style={{ height: `${heightPercent}%` }}
            className={`w-1.5 rounded-full transition-all duration-75 ${
              isActive
                ? "bg-gradient-to-t from-blue-600 via-indigo-500 to-violet-500"
                : "bg-slate-300"
            }`}
          />
        );
      })}
    </div>
  );
};
