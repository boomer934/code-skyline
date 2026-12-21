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
import {
  createDistrictLabelTexture,
  createFacadeTextures,
  type FacadeTexturePair,
} from './windowTexture';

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
  if (severity === 'critical') return theme === 'dusk' ? '#ff635f' : '#b91c1c';
  if (severity === 'high') return theme === 'dusk' ? '#f06058' : '#c43730';
  if (severity === 'medium') return theme === 'dusk' ? '#f0b446' : '#b87a0e';
  if (severity === 'info') return theme === 'dusk' ? '#58b4e8' : '#246ea3';
  return theme === 'dusk' ? '#364963' : '#cbc4b8';
}

/**
 * Smooth vertical atmospheric sky dome (blue-hour twilight in Dusk, warm daylight in Day).
 */
function SkyDome({ theme }: { theme: ThemeMode }) {
  const material = useMemo(() => {
    const zenith = new THREE.Color(theme === 'dusk' ? '#09101d' : '#d4e2f0');
    const mid = new THREE.Color(theme === 'dusk' ? '#15243b' : '#e6e4de');
    const horizon = new THREE.Color(theme === 'dusk' ? '#243959' : '#f2ece2');

    return new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uZenith: { value: zenith },
        uMid: { value: mid },
        uHorizon: { value: horizon },
      },
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldPos = worldPos.xyz;
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: `
        uniform vec3 uZenith;
        uniform vec3 uMid;
        uniform vec3 uHorizon;
        varying vec3 vWorldPos;
        void main() {
          float h = clamp(normalize(vWorldPos).y, 0.0, 1.0);
          vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.35, h));
          col = mix(col, uZenith, smoothstep(0.32, 0.92, h));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
  }, [theme]);

  useEffect(() => {
    return () => {
      material.dispose();
    };
  }, [material]);

  return (
    <mesh material={material}>
      <sphereGeometry args={[240, 32, 20]} />
    </mesh>
  );
}

function BuildingMesh({
  building,
  file,
  mode,
  theme,
  isSelected,
  isHovered,
  isNeighbor,
  dimmed,
  facadePairs,
  onSelect,
  onHover,
}: {
  building: BuildingLayout;
  file: RepoFile | undefined;
  mode: SkylineMode;
  theme: ThemeMode;
  isSelected: boolean;
  isHovered: boolean;
  isNeighbor: boolean;
  dimmed: boolean;
  facadePairs: FacadeTexturePair[];
  onSelect: (path: string) => void;
  onHover: (path: string | null) => void;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const beaconRef = useRef<THREE.Mesh>(null);
  const scaleYRef = useRef(0.08);

  const textureIndex = useMemo(() => {
    const heat = building.heat;
    if (heat >= 0.72) return 2;
    if (heat >= 0.42) return 1;
    return 0;
  }, [building.heat]);

  const activePair = facadePairs[textureIndex]!;

  const baseColor = useMemo(() => {
    if (mode === 'xray') {
      return getSeverityColor(building.highestSeverity, theme);
    }
    return building.baseColor;
  }, [mode, building.highestSeverity, building.baseColor, theme]);

  const isFlagged =
    building.highestSeverity === 'critical' || building.highestSeverity === 'high';
  const isHub = (file?.importedBy.length ?? 0) >= 2;
  const hasSetback = building.height >= 7.5;
  const hasPenthouse = building.height >= 5.5;

  const podiumHeight = 0.28;
  const mainBodyHeight = hasSetback ? building.height * 0.76 : building.height;
  const crownHeight = hasSetback ? building.height * 0.24 : 0;
  const crownTopY = podiumHeight + mainBodyHeight + crownHeight;

  const targetOpacity = dimmed ? 0.22 : 1;
  const emissiveIntensity = useMemo(() => {
    if (isSelected) return 0.95;
    if (isHovered) return 0.85;
    if (mode === 'xray' && isFlagged) return 1.15;
    if (mode === 'xray' && building.highestSeverity === 'medium') return 0.7;
    if (theme === 'dusk') {
      return 0.55 + building.heat * 0.85;
    }
    return isNeighbor ? 0.16 : 0.0;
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
      beaconRef.current.scale.setScalar(0.82 + pulse * 0.42);
    }
  });

  const podiumColor = theme === 'dusk' ? '#243349' : '#cdc5b8';
  const roofTrimHeight = Math.min(0.18, Math.max(0.1, building.height * 0.025));
  const trimColor = isSelected
    ? theme === 'dusk'
      ? '#f2a541'
      : '#c97a16'
    : isHovered
      ? theme === 'dusk'
        ? '#f0f5fa'
        : '#3a4654'
      : mode === 'xray' && isFlagged
        ? '#ff7a76'
        : theme === 'dusk'
          ? '#2a3c55'
          : '#cfc7ba';

  const ringInner = Math.max(building.width, building.depth) * 0.6;
  const ringOuter = Math.max(building.width, building.depth) * 0.72;
  const accentColor = theme === 'dusk' ? '#f2a541' : '#c97a16';

  return (
    <group
      ref={groupRef}
      position={[building.x, 0.24, building.z]}
      scale={[1, 0.08, 1]}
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
      {/* Grounded base podium slab */}
      <mesh position={[0, podiumHeight / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[building.width * 1.04, podiumHeight, building.depth * 1.04]} />
        <meshStandardMaterial
          color={podiumColor}
          roughness={0.75}
          metalness={theme === 'dusk' ? 0.25 : 0.08}
          transparent={dimmed}
          opacity={targetOpacity}
        />
      </mesh>

      {/* Main curtain-wall tower shaft */}
      <mesh position={[0, podiumHeight + mainBodyHeight / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[building.width, mainBodyHeight, building.depth]} />
        <meshStandardMaterial
          color={baseColor}
          map={activePair.map}
          emissive={
            mode === 'xray' && isFlagged
              ? '#ff6b63'
              : isSelected
                ? '#f7c578'
                : theme === 'dusk'
                  ? '#ffffff'
                  : '#000000'
          }
          emissiveMap={activePair.emissiveMap}
          emissiveIntensity={emissiveIntensity}
          roughness={theme === 'dusk' ? 0.36 : 0.72}
          metalness={theme === 'dusk' ? 0.42 : 0.08}
          transparent={dimmed}
          opacity={targetOpacity}
        />
      </mesh>

      {/* Mid parapet rim separating main shaft from stepped crown */}
      <mesh position={[0, podiumHeight + mainBodyHeight + roofTrimHeight / 2, 0]}>
        <boxGeometry args={[building.width * 0.98, roofTrimHeight, building.depth * 0.98]} />
        <meshStandardMaterial
          color={trimColor}
          emissive={isSelected ? accentColor : '#000000'}
          emissiveIntensity={isSelected ? 0.65 : 0}
          roughness={0.35}
          metalness={0.5}
          transparent={dimmed}
          opacity={targetOpacity}
        />
      </mesh>

      {/* Stepped architectural setback crown for tall towers */}
      {hasSetback && (
        <>
          <mesh
            position={[0, podiumHeight + mainBodyHeight + crownHeight / 2, 0]}
            castShadow
            receiveShadow
          >
            <boxGeometry
              args={[building.width * 0.82, crownHeight, building.depth * 0.82]}
            />
            <meshStandardMaterial
              color={baseColor}
              map={activePair.map}
              emissive={
                mode === 'xray' && isFlagged
                  ? '#ff6b63'
                  : isSelected
                    ? '#f7c578'
                    : theme === 'dusk'
                      ? '#ffffff'
                      : '#000000'
              }
              emissiveMap={activePair.emissiveMap}
              emissiveIntensity={emissiveIntensity * 1.08}
              roughness={theme === 'dusk' ? 0.32 : 0.68}
              metalness={theme === 'dusk' ? 0.46 : 0.1}
              transparent={dimmed}
              opacity={targetOpacity}
            />
          </mesh>
          <mesh position={[0, crownTopY + roofTrimHeight / 2, 0]}>
            <boxGeometry
              args={[building.width * 0.84, roofTrimHeight, building.depth * 0.84]}
            />
            <meshStandardMaterial
              color={trimColor}
              emissive={isSelected ? accentColor : '#000000'}
              emissiveIntensity={isSelected ? 0.85 : 0}
              roughness={0.3}
              metalness={0.55}
              transparent={dimmed}
              opacity={targetOpacity}
            />
          </mesh>
        </>
      )}

      {/* Rooftop mechanical penthouse */}
      {hasPenthouse && (
        <mesh position={[0, crownTopY + roofTrimHeight + 0.16, 0]}>
          <boxGeometry
            args={[building.width * 0.42, 0.32, building.depth * 0.42]}
          />
          <meshStandardMaterial
            color={theme === 'dusk' ? '#24344b' : '#c6beb1'}
            roughness={0.55}
            metalness={0.35}
            transparent={dimmed}
            opacity={targetOpacity}
          />
        </mesh>
      )}

      {/* Slim architectural spire/antenna for heavily referenced hub modules */}
      {isHub && !(mode === 'xray' && isFlagged) && (
        <group position={[0, crownTopY + roofTrimHeight + (hasPenthouse ? 0.32 : 0), 0]}>
          <mesh position={[0, 0.65, 0]}>
            <cylinderGeometry args={[0.025, 0.045, 1.3, 8]} />
            <meshStandardMaterial
              color={theme === 'dusk' ? '#95aecb' : '#6c7785'}
              metalness={0.7}
              roughness={0.25}
              transparent={dimmed}
              opacity={targetOpacity}
            />
          </mesh>
          <mesh position={[0, 1.32, 0]}>
            <sphereGeometry args={[0.08, 10, 10]} />
            <meshBasicMaterial color={accentColor} />
          </mesh>
        </group>
      )}

      {/* Double concentric ground beacon ring for selected tower */}
      {isSelected && (
        <group rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.035, 0]}>
          <mesh>
            <ringGeometry args={[ringInner, ringOuter, 40]} />
            <meshBasicMaterial color={accentColor} transparent opacity={0.95} />
          </mesh>
          <mesh>
            <ringGeometry args={[ringOuter + 0.14, ringOuter + 0.22, 40]} />
            <meshBasicMaterial color={accentColor} transparent opacity={0.42} />
          </mesh>
        </group>
      )}

      {/* Security X-Ray vertical hazard beam & pulsing beacon */}
      {mode === 'xray' && isFlagged && (
        <group position={[0, crownTopY + 0.28, 0]}>
          <mesh position={[0, 1.15, 0]}>
            <cylinderGeometry args={[0.09, 0.22, 2.3, 12, 1, true]} />
            <meshBasicMaterial
              color="#ff635f"
              transparent
              opacity={0.26}
              side={THREE.DoubleSide}
              depthWrite={false}
            />
          </mesh>
          <mesh position={[0, 0.9, 0]}>
            <cylinderGeometry args={[0.035, 0.035, 1.8, 8]} />
            <meshBasicMaterial color="#ff635f" transparent opacity={0.9} />
          </mesh>
          <mesh ref={beaconRef} position={[0, 1.88, 0]}>
            <sphereGeometry args={[0.25, 16, 16]} />
            <meshBasicMaterial color="#ff635f" />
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
        ? '#2e1c22'
        : '#f2e0de'
      : theme === 'dusk'
        ? district.colorIndex % 2 === 0
          ? '#192436'
          : '#1d2a3f'
        : district.colorIndex % 2 === 0
          ? '#e0dad0'
          : '#d9d2c7';

  const borderColor =
    mode === 'xray' && district.riskScore >= 38
      ? '#f06058'
      : theme === 'dusk'
        ? '#395070'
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

  const labelHeight = Math.min(1.12, Math.max(0.72, district.depth * 0.085));
  const labelWidth = Math.min(district.width * 0.72, labelHeight * labelData.aspect);

  return (
    <group position={[district.x, 0, district.z]}>
      <mesh position={[0, 0.12, 0]} receiveShadow>
        <boxGeometry args={[district.width, 0.24, district.depth]} />
        <meshStandardMaterial color={slabColor} roughness={0.82} metalness={0.18} />
      </mesh>
      <Line
        points={borderPoints}
        color={borderColor}
        lineWidth={1.25}
        transparent
        opacity={theme === 'dusk' ? 0.85 : 0.7}
      />
      {/* Native WebGL flat architectural label (zero DOM z-index bleed or unmount races) */}
      <mesh
        position={[-hw + labelWidth / 2 + 0.35, 0.268, hd + labelHeight * 0.56]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <planeGeometry args={[labelWidth, labelWidth / labelData.aspect]} />
        <meshBasicMaterial map={labelData.texture} transparent depthWrite={false} />
      </mesh>
    </group>
  );
}

interface ArcData {
  key: string;
  curve: THREE.QuadraticBezierCurve3;
  points: THREE.Vector3[];
  color: string;
  phaseOffset: number;
}

function AnimatedArc({ arc }: { arc: ArcData }) {
  const beadRef = useRef<THREE.Mesh>(null);

  useFrame((state) => {
    if (!beadRef.current) return;
    const t = (state.clock.elapsedTime * 0.38 + arc.phaseOffset) % 1;
    arc.curve.getPoint(t, beadRef.current.position);
  });

  return (
    <group>
      <Line
        points={arc.points}
        color={arc.color}
        lineWidth={2.2}
        transparent
        opacity={0.78}
      />
      <mesh ref={beadRef}>
        <sphereGeometry args={[0.16, 10, 10]} />
        <meshBasicMaterial color={arc.color} />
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
  const arcs = useMemo<ArcData[]>(() => {
    if (!activePath) return [];
    const file = filesByPath.get(activePath);
    const origin = buildingsByPath.get(activePath);
    if (!file || !origin) return [];

    const out: ArcData[] = [];

    const makeArc = (
      from: BuildingLayout,
      to: BuildingLayout,
      color: string,
      key: string,
      idx: number
    ) => {
      const start = new THREE.Vector3(from.x, from.height + 0.65, from.z);
      const end = new THREE.Vector3(to.x, to.height + 0.65, to.z);
      const dist = start.distanceTo(end);
      const mid = start.clone().lerp(end, 0.5);
      mid.y = Math.max(start.y, end.y) + Math.min(12, Math.max(2.8, dist * 0.3));
      const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
      out.push({
        key,
        curve,
        points: curve.getPoints(32),
        color,
        phaseOffset: (idx * 0.27) % 1,
      });
    };

    file.imports.forEach((imp, idx) => {
      const target = buildingsByPath.get(imp);
      if (target) {
        makeArc(
          origin,
          target,
          theme === 'dusk' ? '#58b4e8' : '#246ea3',
          `out:${imp}`,
          idx
        );
      }
    });

    file.importedBy.forEach((dep, idx) => {
      const source = buildingsByPath.get(dep);
      if (source) {
        makeArc(
          source,
          origin,
          theme === 'dusk' ? '#f2a541' : '#c97a16',
          `in:${dep}`,
          idx
        );
      }
    });

    return out;
  }, [activePath, filesByPath, buildingsByPath, theme]);

  return (
    <group>
      {arcs.map((arc) => (
        <AnimatedArc key={arc.key} arc={arc} />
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
    return new THREE.Vector3(r * 1.18, r * 0.86, r * 1.28);
  }, [city.bounds.radius]);

  useEffect(() => {
    desiredPosRef.current = defaultPosition.clone();
    desiredTargetRef.current = new THREE.Vector3(0, 2.6, 0);
  }, [city, resetNonce, defaultPosition]);

  useEffect(() => {
    if (!flyRequest) return;
    const b = buildingsByPath.get(flyRequest.path);
    if (!b) return;
    desiredTargetRef.current = new THREE.Vector3(b.x, Math.max(2, b.height * 0.55), b.z);
    desiredPosRef.current = new THREE.Vector3(
      b.x + Math.max(10, b.width * 4),
      Math.max(9, b.height + 7),
      b.z + Math.max(12, b.depth * 4.5)
    );
  }, [flyRequest, buildingsByPath]);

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
      maxDistance={Math.max(90, city.bounds.radius * 3.4)}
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
  const facadePairs = useMemo(() => {
    return [
      createFacadeTextures({ theme, variantSeed: 101, litRatio: 0.2 }),
      createFacadeTextures({ theme, variantSeed: 202, litRatio: 0.45 }),
      createFacadeTextures({ theme, variantSeed: 303, litRatio: 0.72 }),
    ];
  }, [theme]);

  useEffect(() => {
    return () => {
      facadePairs.forEach((p) => p.dispose());
    };
  }, [facadePairs]);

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

  const fogColor = theme === 'dusk' ? '#17253b' : '#eae5dc';
  const gridMainColor = theme === 'dusk' ? '#2c4160' : '#ccc4b7';
  const gridSubColor = theme === 'dusk' ? '#1d2b40' : '#dad3c7';

  return (
    <>
      <SkyDome theme={theme} />
      <fog
        attach="fog"
        args={[
          fogColor,
          Math.max(58, city.bounds.radius * 2.0),
          Math.max(150, city.bounds.radius * 4.8),
        ]}
      />

      {/* Balanced architectural 3-point + hemisphere lighting */}
      <hemisphereLight
        args={
          theme === 'dusk'
            ? ['#729bd1', '#1e2b3e', 1.1]
            : ['#ffffff', '#d4cab8', 0.95]
        }
      />
      <directionalLight
        position={[30, 48, 28]}
        intensity={theme === 'dusk' ? 1.45 : 1.45}
        color={theme === 'dusk' ? '#dfeeff' : '#fff7e8'}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-city.bounds.width}
        shadow-camera-right={city.bounds.width}
        shadow-camera-top={city.bounds.depth}
        shadow-camera-bottom={-city.bounds.depth}
      />
      <directionalLight
        position={[-26, 20, -24]}
        intensity={theme === 'dusk' ? 0.85 : 0.4}
        color={theme === 'dusk' ? '#f2a852' : '#8cb4d8'}
      />
      {theme === 'dusk' && (
        <directionalLight position={[18, 12, -36]} intensity={0.45} color="#5a8fd6" />
      )}

      {/* Architectural ground plane & drafting grid */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, -0.02, 0]}
        receiveShadow
        onClick={() => onSelect(null)}
      >
        <planeGeometry args={[460, 460]} />
        <meshStandardMaterial
          color={theme === 'dusk' ? '#121b2a' : '#e6e0d6'}
          roughness={0.92}
          metalness={theme === 'dusk' ? 0.14 : 0}
        />
      </mesh>
      <gridHelper
        args={[
          Math.max(130, Math.ceil(city.bounds.radius * 4.2)),
          64,
          gridMainColor,
          gridSubColor,
        ]}
        position={[0, 0.01, 0]}
      />

      {/* District slabs */}
      {city.districts.map((district) => (
        <DistrictPlinth key={district.name} district={district} theme={theme} mode={mode} />
      ))}

      {/* Stepped architectural towers */}
      {city.buildings.map((building) => {
        const isSelected = selectedPath === building.filePath;
        const isHovered = hoveredPath === building.filePath;
        const isNeighbor = activePath !== null && neighborSet.has(building.filePath);
        const dimmed = focusMode && selectedPath !== null && !neighborSet.has(building.filePath);
        return (
          <BuildingMesh
            key={building.filePath}
            building={building}
            file={filesByPath.get(building.filePath)}
            mode={mode}
            theme={theme}
            isSelected={isSelected}
            isHovered={isHovered}
            isNeighbor={isNeighbor}
            dimmed={dimmed}
            facadePairs={facadePairs}
            onSelect={(path) => onSelect(path)}
            onHover={onHover}
          />
        );
      })}

      {/* Animated dependency arcs */}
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
          camera={{ fov: 42, near: 0.4, far: 520, position: [38, 26, 42] }}
          gl={{
            antialias: true,
            toneMapping: THREE.ACESFilmicToneMapping,
            toneMappingExposure: 1.08,
          }}
          onPointerMissed={() => props.onSelect(null)}
        >
          <CityWorld {...props} />
        </Canvas>
      </div>
    </WebGLErrorBoundary>
  );
}
