import { Component, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Line, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import type {
  BuildingLayout,
  CityLayout,
  DistrictLayout,
  FindingSeverity,
  RepoFile,
} from '../../core/types';
import { createDistrictLabelTexture, createFacadeTexture } from './windowTexture';

export type SkylineMode = 'architecture' | 'xray';
export type ThemeMode = 'dusk' | 'day';

interface SkylineSceneProps {
  city: CityLayout;
  filesByPath: Map<string, RepoFile>;
  mode: SkylineMode;
  theme: ThemeMode;
  selectedPath: string | null;
  hoveredPath: string | null;
  focusMode: boolean;
  flyRequest: { path: string; nonce: number } | null;
  resetNonce: number;
  onSelect: (path: string | null) => void;
  onHover: (path: string | null) => void;
}

class WebGLErrorBoundary extends Component<
  { children: ReactNode; fallbackMessage?: string },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-full w-full items-center justify-center p-8 text-center">
          <div className="hud-surface max-w-md rounded-xl p-6">
            <h2 className="text-base font-semibold text-[var(--ink)]">
              3D view unavailable in this browser context
            </h2>
            <p className="mt-2 text-sm text-[var(--ink-secondary)]">
              {this.props.fallbackMessage ??
                'WebGL could not initialize. Switch to Quick Scanner to inspect the full repository report and security findings.'}
            </p>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function getSeverityColor(severity: FindingSeverity | undefined, theme: ThemeMode): string {
  if (severity === 'critical') return theme === 'dusk' ? '#ff5b57' : '#b91c1c';
  if (severity === 'high') return theme === 'dusk' ? '#e5534b' : '#c43730';
  if (severity === 'medium') return theme === 'dusk' ? '#e5a93b' : '#b87a0e';
  if (severity === 'info') return theme === 'dusk' ? '#4ea8de' : '#246ea3';
  return theme === 'dusk' ? '#253242' : '#cfc9be';
}

function BuildingMesh({
  building,
  mode,
  theme,
  isSelected,
  isHovered,
  isNeighbor,
  dimmed,
  emissiveTextures,
  onSelect,
  onHover,
}: {
  building: BuildingLayout;
  mode: SkylineMode;
  theme: ThemeMode;
  isSelected: boolean;
  isHovered: boolean;
  isNeighbor: boolean;
  dimmed: boolean;
  emissiveTextures: THREE.CanvasTexture[];
  onSelect: (path: string) => void;
  onHover: (path: string | null) => void;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const beaconRef = useRef<THREE.Mesh>(null);
  const scaleYRef = useRef(0.06);

  const textureIndex = useMemo(() => {
    const heat = building.heat;
    if (heat >= 0.72) return 2;
    if (heat >= 0.42) return 1;
    return 0;
  }, [building.heat]);

  const baseColor = useMemo(() => {
    if (mode === 'xray') {
      return getSeverityColor(building.highestSeverity, theme);
    }
    return building.baseColor;
  }, [mode, building.highestSeverity, building.baseColor, theme]);

  const isFlagged =
    building.highestSeverity === 'critical' || building.highestSeverity === 'high';

  const targetOpacity = dimmed ? 0.22 : 1;
  const emissiveIntensity = useMemo(() => {
    if (isSelected) return 0.55;
    if (isHovered) return 0.42;
    if (mode === 'xray' && isFlagged) return 0.52;
    if (mode === 'xray' && building.highestSeverity === 'medium') return 0.28;
    if (theme === 'dusk') {
      return 0.14 + building.heat * 0.48;
    }
    return isNeighbor ? 0.15 : 0.04;
  }, [
    isSelected,
    isHovered,
    isNeighbor,
    mode,
    isFlagged,
    building.highestSeverity,
    building.heat,
    theme,
  ]);

  useFrame((state, delta) => {
    const clampedDelta = Math.min(delta, 0.05);
    const targetScale = isHovered ? 1.035 : 1;
    scaleYRef.current = THREE.MathUtils.lerp(scaleYRef.current, targetScale, clampedDelta * 7);

    if (groupRef.current) {
      groupRef.current.scale.y = scaleYRef.current;
    }
    if (beaconRef.current && mode === 'xray' && isFlagged) {
      const pulse = 0.65 + Math.sin(state.clock.elapsedTime * 3.8 + building.x) * 0.35;
      beaconRef.current.scale.setScalar(0.85 + pulse * 0.38);
    }
  });

  const roofTrimHeight = Math.min(0.18, building.height * 0.08);
  const trimColor = isSelected
    ? theme === 'dusk'
      ? '#e89b3c'
      : '#c97a16'
    : isHovered
      ? '#e6edf5'
      : mode === 'xray' && isFlagged
        ? '#ff7a76'
        : theme === 'dusk'
          ? '#1a2433'
          : '#d6cfc4';

  return (
    <group
      ref={groupRef}
      position={[building.x, 0.24, building.z]}
      scale={[1, 0.06, 1]}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(building.filePath);
      }}
      onPointerOver={(e) => {
        e.stopPropagation();
        document.body.style.cursor = 'pointer';
        onHover(building.filePath);
      }}
      onPointerOut={() => {
        document.body.style.cursor = 'auto';
        onHover(null);
      }}
    >
      {/* Main architectural tower */}
      <mesh
        position={[0, building.height / 2, 0]}
        castShadow
        receiveShadow
      >
        <boxGeometry args={[building.width, building.height, building.depth]} />
        <meshStandardMaterial
          color={baseColor}
          map={emissiveTextures[textureIndex]}
          emissive={
            mode === 'xray'
              ? baseColor
              : isSelected
                ? theme === 'dusk'
                  ? '#e89b3c'
                  : '#c97a16'
                : theme === 'dusk'
                  ? baseColor
                  : '#ffffff'
          }
          emissiveMap={theme === 'dusk' ? emissiveTextures[textureIndex] : undefined}
          emissiveIntensity={emissiveIntensity}
          roughness={theme === 'dusk' ? 0.44 : 0.72}
          metalness={theme === 'dusk' ? 0.35 : 0.08}
          transparent={dimmed}
          opacity={targetOpacity}
        />
      </mesh>

      {/* Architectural roof parapet / cap */}
      <mesh position={[0, building.height + roofTrimHeight / 2, 0]}>
        <boxGeometry
          args={[building.width * 0.94, roofTrimHeight, building.depth * 0.94]}
        />
        <meshStandardMaterial
          color={trimColor}
          roughness={0.35}
          metalness={0.45}
          transparent={dimmed}
          opacity={targetOpacity}
        />
      </mesh>

      {/* Selected amber ground beacon ring */}
      {isSelected && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.04, 0]}>
          <ringGeometry
            args={[
              Math.max(building.width, building.depth) * 0.62,
              Math.max(building.width, building.depth) * 0.78,
              32,
            ]}
          />
          <meshBasicMaterial
            color={theme === 'dusk' ? '#e89b3c' : '#c97a16'}
            transparent
            opacity={0.95}
          />
        </mesh>
      )}

      {/* Security X-Ray spire beacon for high/critical buildings */}
      {mode === 'xray' && isFlagged && (
        <group position={[0, building.height + 0.35, 0]}>
          <mesh position={[0, 0.75, 0]}>
            <cylinderGeometry args={[0.04, 0.04, 1.5, 8]} />
            <meshBasicMaterial color="#ff5b57" transparent opacity={0.85} />
          </mesh>
          <mesh ref={beaconRef} position={[0, 1.58, 0]}>
            <sphereGeometry args={[0.24, 14, 14]} />
            <meshBasicMaterial color="#ff5b57" />
          </mesh>
        </group>
      )}
    </group>
  );
}

function DistrictPlinth({
  district,
  theme,
  mode,
}: {
  district: DistrictLayout;
  theme: ThemeMode;
  mode: SkylineMode;
}) {
  const labelData = useMemo(
    () => createDistrictLabelTexture(district.name, theme),
    [district.name, theme]
  );

  useEffect(() => {
    return () => {
      labelData.texture.dispose();
    };
  }, [labelData]);

  const slabColor =
    mode === 'xray' && district.riskScore >= 38
      ? theme === 'dusk'
        ? '#26181c'
        : '#f2e0de'
      : theme === 'dusk'
        ? district.colorIndex % 2 === 0
          ? '#131b26'
          : '#16202d'
        : district.colorIndex % 2 === 0
          ? '#e0dad0'
          : '#d9d2c7';

  const borderColor =
    mode === 'xray' && district.riskScore >= 38
      ? '#e5534b'
      : theme === 'dusk'
        ? '#253345'
        : '#beb6a8';

  const hw = district.width / 2;
  const hd = district.depth / 2;
  const borderPoints: Array<[number, number, number]> = [
    [-hw, 0.255, -hd],
    [hw, 0.255, -hd],
    [hw, 0.255, hd],
    [-hw, 0.255, hd],
    [-hw, 0.255, -hd],
  ];

  const labelHeight = Math.min(1.05, Math.max(0.68, district.depth * 0.08));
  const labelWidth = Math.min(district.width * 0.72, labelHeight * labelData.aspect);

  return (
    <group position={[district.x, 0, district.z]}>
      <mesh position={[0, 0.12, 0]} receiveShadow>
        <boxGeometry args={[district.width, 0.24, district.depth]} />
        <meshStandardMaterial color={slabColor} roughness={0.85} metalness={0.12} />
      </mesh>
      <Line
        points={borderPoints}
        color={borderColor}
        lineWidth={1}
        transparent
        opacity={0.7}
      />
      {/* Native WebGL flat architectural label (zero DOM z-index bleed or unmount races) */}
      <mesh
        position={[-hw + labelWidth / 2 + 0.35, 0.265, hd + labelHeight * 0.56]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <planeGeometry args={[labelWidth, labelWidth / labelData.aspect]} />
        <meshBasicMaterial
          map={labelData.texture}
          transparent
          depthWrite={false}
        />
      </mesh>
    </group>
  );
}

function DependencyArcs({
  activePath,
  filesByPath,
  buildingsByPath,
  theme,
}: {
  activePath: string | null;
  filesByPath: Map<string, RepoFile>;
  buildingsByPath: Map<string, BuildingLayout>;
  theme: ThemeMode;
}) {
  const arcs = useMemo(() => {
    if (!activePath) return [];
    const file = filesByPath.get(activePath);
    const origin = buildingsByPath.get(activePath);
    if (!file || !origin) return [];

    const out: Array<{
      key: string;
      points: THREE.Vector3[];
      color: string;
    }> = [];

    const makeArc = (
      from: BuildingLayout,
      to: BuildingLayout,
      color: string,
      key: string
    ) => {
      const start = new THREE.Vector3(from.x, from.height + 0.35, from.z);
      const end = new THREE.Vector3(to.x, to.height + 0.35, to.z);
      const dist = start.distanceTo(end);
      const mid = start.clone().lerp(end, 0.5);
      mid.y = Math.max(start.y, end.y) + Math.min(11, Math.max(2.6, dist * 0.28));
      const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
      out.push({ key, points: curve.getPoints(28), color });
    };

    for (const imp of file.imports) {
      const target = buildingsByPath.get(imp);
      if (target) {
        makeArc(
          origin,
          target,
          theme === 'dusk' ? '#4ea8de' : '#246ea3',
          `out:${imp}`
        );
      }
    }

    for (const dep of file.importedBy) {
      const source = buildingsByPath.get(dep);
      if (source) {
        makeArc(
          source,
          origin,
          theme === 'dusk' ? '#e89b3c' : '#c97a16',
          `in:${dep}`
        );
      }
    }

    return out;
  }, [activePath, filesByPath, buildingsByPath, theme]);

  return (
    <group>
      {arcs.map((arc) => (
        <Line
          key={arc.key}
          points={arc.points}
          color={arc.color}
          lineWidth={2}
          transparent
          opacity={0.86}
        />
      ))}
    </group>
  );
}

function CameraController({
  city,
  buildingsByPath,
  flyRequest,
  resetNonce,
}: {
  city: CityLayout;
  buildingsByPath: Map<string, BuildingLayout>;
  flyRequest: { path: string; nonce: number } | null;
  resetNonce: number;
}) {
  const controlsRef = useRef<OrbitControlsImpl>(null);
  const { camera } = useThree();
  const desiredPosRef = useRef<THREE.Vector3 | null>(null);
  const desiredTargetRef = useRef<THREE.Vector3 | null>(null);

  const defaultPosition = useMemo(() => {
    const r = Math.max(20, city.bounds.radius);
    return new THREE.Vector3(r * 1.18, r * 0.88, r * 1.28);
  }, [city.bounds.radius]);

  // Reset camera when repo changes or user requests reset
  useEffect(() => {
    desiredPosRef.current = defaultPosition.clone();
    desiredTargetRef.current = new THREE.Vector3(0, 2.2, 0);
  }, [city, resetNonce, defaultPosition]);

  // Fly to building on request
  useEffect(() => {
    if (!flyRequest) return;
    const b = buildingsByPath.get(flyRequest.path);
    if (!b) return;
    desiredTargetRef.current = new THREE.Vector3(b.x, Math.max(1.8, b.height * 0.55), b.z);
    desiredPosRef.current = new THREE.Vector3(
      b.x + Math.max(9, b.width * 4),
      Math.max(8, b.height + 6.5),
      b.z + Math.max(11, b.depth * 4.5)
    );
  }, [flyRequest, buildingsByPath]);

  // Stop gliding the moment user drags/zooms
  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    const handleStart = () => {
      desiredPosRef.current = null;
      desiredTargetRef.current = null;
    };
    controls.addEventListener('start', handleStart);
    return () => {
      controls.removeEventListener('start', handleStart);
    };
  }, []);

  useFrame((_, delta) => {
    const controls = controlsRef.current;
    if (!controls || !desiredPosRef.current || !desiredTargetRef.current) return;

    const factor = 1 - Math.exp(-Math.min(delta, 0.05) * 5.2);
    camera.position.lerp(desiredPosRef.current, factor);
    controls.target.lerp(desiredTargetRef.current, factor);
    controls.update();

    if (
      camera.position.distanceTo(desiredPosRef.current) < 0.08 &&
      controls.target.distanceTo(desiredTargetRef.current) < 0.08
    ) {
      desiredPosRef.current = null;
      desiredTargetRef.current = null;
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping
      dampingFactor={0.07}
      minDistance={6}
      maxDistance={Math.max(85, city.bounds.radius * 3.4)}
      maxPolarAngle={Math.PI / 2 - 0.05}
    />
  );
}

function CityWorld({
  city,
  filesByPath,
  mode,
  theme,
  selectedPath,
  hoveredPath,
  focusMode,
  flyRequest,
  resetNonce,
  onSelect,
  onHover,
}: SkylineSceneProps) {
  const emissiveTextures = useMemo(() => {
    return [
      createFacadeTexture({ theme, variantSeed: 101, litRatio: 0.16 }),
      createFacadeTexture({ theme, variantSeed: 202, litRatio: 0.42 }),
      createFacadeTexture({ theme, variantSeed: 303, litRatio: 0.72 }),
    ];
  }, [theme]);

  useEffect(() => {
    return () => {
      emissiveTextures.forEach((t) => t.dispose());
    };
  }, [emissiveTextures]);

  const buildingsByPath = useMemo(
    () => new Map(city.buildings.map((b) => [b.filePath, b])),
    [city.buildings]
  );

  const activePath = selectedPath ?? hoveredPath;
  const neighborSet = useMemo(() => {
    const set = new Set<string>();
    if (!activePath) return set;
    set.add(activePath);
    const f = filesByPath.get(activePath);
    if (f) {
      f.imports.forEach((p) => set.add(p));
      f.importedBy.forEach((p) => set.add(p));
    }
    return set;
  }, [activePath, filesByPath]);

  const bgColor = theme === 'dusk' ? '#0b0f14' : '#eae5dc';
  const gridColor = theme === 'dusk' ? '#1a2534' : '#d0c9bd';

  return (
    <>
      <color attach="background" args={[bgColor]} />
      <fog attach="fog" args={[bgColor, Math.max(45, city.bounds.radius * 1.6), Math.max(120, city.bounds.radius * 4.2)]} />

      <ambientLight intensity={theme === 'dusk' ? 0.42 : 0.78} />
      <directionalLight
        position={[28, 46, 26]}
        intensity={theme === 'dusk' ? 1.1 : 1.35}
        color={theme === 'dusk' ? '#dce8f8' : '#fff7e8'}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-city.bounds.width}
        shadow-camera-right={city.bounds.width}
        shadow-camera-top={city.bounds.depth}
        shadow-camera-bottom={-city.bounds.depth}
      />
      <directionalLight
        position={[-24, 18, -22]}
        intensity={theme === 'dusk' ? 0.5 : 0.35}
        color={theme === 'dusk' ? '#e89b3c' : '#8cb4d8'}
      />

      {/* Base plinth & drafting grid */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, -0.02, 0]}
        receiveShadow
        onClick={() => onSelect(null)}
      >
        <planeGeometry args={[420, 420]} />
        <meshStandardMaterial
          color={theme === 'dusk' ? '#0d131c' : '#e6e0d6'}
          roughness={0.95}
        />
      </mesh>
      <gridHelper
        args={[Math.max(120, Math.ceil(city.bounds.radius * 4)), 60, gridColor, gridColor]}
        position={[0, 0.01, 0]}
      />

      {/* District slabs */}
      {city.districts.map((district) => (
        <DistrictPlinth key={district.name} district={district} theme={theme} mode={mode} />
      ))}

      {/* Buildings */}
      {city.buildings.map((building) => {
        const isSelected = selectedPath === building.filePath;
        const isHovered = hoveredPath === building.filePath;
        const isNeighbor = activePath !== null && neighborSet.has(building.filePath);
        const dimmed = focusMode && selectedPath !== null && !neighborSet.has(building.filePath);
        return (
          <BuildingMesh
            key={building.filePath}
            building={building}
            mode={mode}
            theme={theme}
            isSelected={isSelected}
            isHovered={isHovered}
            isNeighbor={isNeighbor}
            dimmed={dimmed}
            emissiveTextures={emissiveTextures}
            onSelect={(path) => onSelect(path)}
            onHover={onHover}
          />
        );
      })}

      {/* Dependency arcs for selected / hovered building */}
      <DependencyArcs
        activePath={activePath}
        filesByPath={filesByPath}
        buildingsByPath={buildingsByPath}
        theme={theme}
      />

      <CameraController
        city={city}
        buildingsByPath={buildingsByPath}
        flyRequest={flyRequest}
        resetNonce={resetNonce}
      />
    </>
  );
}

export function SkylineScene(props: SkylineSceneProps) {
  return (
    <WebGLErrorBoundary>
      <div className="relative h-full w-full">
        <Canvas
          shadows
          dpr={[1, 2]}
          camera={{ fov: 42, near: 0.4, far: 450, position: [34, 24, 38] }}
          onPointerMissed={() => props.onSelect(null)}
        >
          <CityWorld {...props} />
        </Canvas>
      </div>
    </WebGLErrorBoundary>
  );
}
