import { Composition, registerRoot } from "remotion";
import { FPS, frameOf, TEMPLATES } from "./templates";
import type { AssetProps, TemplateId } from "./templates";

function Root() {
  return (
    <>
      {(Object.keys(TEMPLATES) as TemplateId[]).map((id) => (
        <Composition
          key={id}
          id={id}
          component={TEMPLATES[id].component as React.FC<AssetProps>}
          fps={FPS}
          width={1080}
          height={1920}
          durationInFrames={90}
          defaultProps={{ ...TEMPLATES[id].defaults, ratio: "9:16" as const }}
          calculateMetadata={({ props }) => ({
            ...frameOf(props.ratio),
            durationInFrames: Math.max(15, Math.round(props.duration * FPS)),
          })}
        />
      ))}
    </>
  );
}

registerRoot(Root);
