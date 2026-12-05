import { useEffect, useState } from "react";
import * as THREE from "three";
import { acquireModel, createModelInstance } from "@/lib/model-loader";
import type { ModelConfig } from "@/lib/model-props";
import type { Token } from "@/lib/scene-data";

export default function ModelProp({ token, model, floorY, interactive, onSelect, affectedColor }: {
  token: Token;
  model: ModelConfig;
  floorY: number;
  interactive: boolean;
  onSelect: (id: string) => void;
  affectedColor?: string | undefined;
}) {
  const [loaded, setLoaded] = useState<{ file: string; sizeFt: number; object: THREE.Group } | null>(null);
  useEffect(() => {
    let active = true;
    const resource = acquireModel(model.file);
    void resource.promise.then((source) => {
      if (active) setLoaded({ file: model.file, sizeFt: model.sizeFt, object: createModelInstance(source, model.sizeFt) });
    }).catch(() => { if (active) setLoaded(null); });
    return () => { active = false; resource.release(); };
  }, [model.file, model.sizeFt]);
  const object = loaded?.file === model.file && loaded.sizeFt === model.sizeFt ? loaded.object : null;
  const size = model.sizeFt / 5;
  return (
    <group position={[token.x, floorY, token.z]} onClick={(event) => {
      if (!interactive || event.delta > 6) return;
      event.stopPropagation();
      onSelect(token.id);
    }}>
      {affectedColor && <mesh rotation-x={-Math.PI / 2} position-y={0.004} renderOrder={12}>
        <ringGeometry args={[size * 0.42, size * 0.5, 32]} />
        <meshBasicMaterial color={affectedColor} transparent opacity={0.9} depthWrite={false} toneMapped={false} />
      </mesh>}
      <group position-y={model.heightFt / 5} rotation-y={THREE.MathUtils.degToRad(model.rotationDeg)}>
        {object ? <primitive object={object} dispose={null} /> : <mesh position-y={size / 2}>
          <boxGeometry args={[size, size, size]} />
          <meshStandardMaterial color="gray" roughness={1} />
        </mesh>}
      </group>
    </group>
  );
}