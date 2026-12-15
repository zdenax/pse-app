// The lamps of each room on and off. The scene has one set of lights for both rooms; its result is multiplied
// in the shader by how lit the place is: 1 with the lamps on (the same picture as without this file), otherwise
// what comes from the windows, from the corridor and through the open door. Only uniforms change, so a switch
// costs no shader compilation, and there is no additional light for three.js to loop over. What shines by
// itself (emissive, MeshBasicMaterial) is added after it and stays bright.

import { MeshStandardMaterial, Vector3, type Material, type Object3D, type WebGLProgramParametersWithUniforms } from "three";
import { classroom, classroomCorridorDoor, classroomWindows, doorBetween, doorLeaf, rackRoomWindow, roomSize, windowY, type RoomID } from "./layout";

const f = (v: number) => v.toFixed(4);
const middle = (roomSize.width + classroom.minZ) / 2;
const daylight = ([a, b]: [number, number]) => `opening(vec3(-0.3, ${f((windowY.sill + windowY.top) / 2)}, ${f((a + b) / 2)}), vec3(1.0, 0.0, 0.0), ${f((b - a) * (windowY.top - windowY.sill))}, p, n)`;
const glass = { from: classroomCorridorDoor.z + classroomCorridorDoor.width / 2, to: classroomCorridorDoor.glassToZ, h: classroomCorridorDoor.height };

const vertex = `
#include <project_vertex>
vRoomPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;`;

const common = `
varying vec3 vRoomPos;
/** Lamps of 7.09 and 7.07, and how far the door between them is open; all 0...1. */
uniform vec3 roomLamps;

/** 0 = in 7.09, 1 = in 7.07. Sharp at the closed leaf, soft in the open doorway. */
float roomSide( float z ) {
  float open = roomLamps.z;
  float at = mix( ${f(doorLeaf.hinge.z - doorLeaf.back - 0.003)}, ${f(middle)}, open );
  float soft = mix( 0.002, 0.09, open );
  return smoothstep( at - soft, at + soft, z );
}
bool outside( vec3 p ) { return p.x > ${f(classroom.maxX + 0.06)} || p.x < -0.29; }

/** Light from an opening (centre, direction into the room, area) on a surface: 1 = right at it. */
float opening( vec3 centre, vec3 into, float area, vec3 p, vec3 n ) {
  vec3 d = centre - p;
  float r2 = dot( d, d );
  d *= inversesqrt( r2 );
  return area * max( - dot( d, into ), 0.0 ) * max( 0.85 * dot( d, n ) + 0.15, 0.0 ) / ( 3.14 * r2 + area );
}

/** The beam of the nearest lamp of the other room that falls through the doorway. */
float beam( vec3 lamp, vec3 p, vec3 n ) {
  vec3 d = lamp - p;
  vec2 q = p.xy + d.xy * ( ${f(middle)} - p.z ) / d.z;
  float w = 0.03 + 0.07 * abs( p.z - ${f(middle)} ); // the lamp is long: the edge is softer further away
  float inside = ( 1.0 - smoothstep( - w, w, abs( q.x - ${f(doorBetween.centerX)} ) - ${f(doorBetween.width / 2 - 0.02)} ) ) * ( 1.0 - smoothstep( - w, w, q.y - ${f(doorBetween.height)} ) );
  return inside * max( dot( normalize( d ), n ), 0.0 ) * 3.0 / ( 1.0 + dot( d, d ) * 0.35 );
}

vec3 roomLight( vec3 p, vec3 n ) {
  if ( ( roomLamps.x >= 1.0 && roomLamps.y >= 1.0 ) || outside( p ) ) return vec3( 1.0 );
  float side = roomSide( p.z + 0.02 * n.z ); // a surface belongs to the room it faces
  float on = mix( roomLamps.x, roomLamps.y, side );
  float other = mix( roomLamps.y, roomLamps.x, side ) * roomLamps.z;
  float sky = mix( ${daylight(rackRoomWindow)}, ${classroomWindows.map(daylight).join(" + ")}, side );
  float door = opening( vec3( ${f(doorBetween.centerX)}, ${f(doorBetween.height / 2)}, ${f(middle)} ), vec3( 0.0, 0.0, side * 2.0 - 1.0 ), ${f(doorBetween.width * doorBetween.height)}, p, n );
  float through = other * ( 0.6 * door + 0.5 * beam( mix( vec3( 6.35, 2.6, 3.5 ), vec3( 5.2, 3.0, 1.3 ), side ), p, n ) + 0.012 );
  float corridor = side * opening( vec3( ${f(classroom.maxX)}, ${f(glass.h / 2)}, ${f((glass.from + glass.to) / 2)} ), vec3( -1.0, 0.0, 0.0 ), ${f((glass.to - glass.from) * glass.h)}, p, n );
  vec3 off = vec3( 0.62, 0.8, 1.0 ) * ( 0.05 + 0.6 * sky ) + vec3( 1.0, 0.93, 0.82 ) * ( through + 0.5 * corridor );
  return mix( off, vec3( 1.0 ), on );
}`;

/** Surfaces. In Kit meshes a vertex alpha below 1 marks parts that shine by themselves in the dark (`selfLit`). */
const lit = `
#include <aomap_fragment>
{
  vec3 light = roomLight( vRoomPos, transformDirectionByInverseViewMatrix( normal, viewMatrix ) );
  #if defined( OPAQUE ) && defined( USE_COLOR_ALPHA )
    light = max( light, 1.0 - vColor.a );
  #endif
  reflectedLight.directDiffuse *= light;
  reflectedLight.indirectDiffuse *= light;
  reflectedLight.directSpecular *= light;
  reflectedLight.indirectSpecular *= light;
  totalEmissiveRadiance += ( 1.0 - min( light.g, 1.0 ) ) * vec3( 0.003, 0.0038, 0.005 ); // black things do not vanish
}`;

/** The lamps themselves: a switched-off tube is dull, the one in the corridor stays on. */
const lampFace = `
#include <color_fragment>
if ( ! outside( vRoomPos ) ) diffuseColor.rgb *= mix( 0.045, 1.0, mix( roomLamps.x, roomLamps.y, roomSide( vRoomPos.z ) ) );`;

/** Vertex alpha for `Kit.box`: this part keeps its brightness when the lamps are off. */
export const selfLit = 0.1;

export class RoomLight {
  /** x = 7.09, y = 7.07, z = the door. */
  private readonly lamps = { value: new Vector3(1, 1, 1) };
  private readonly patched = new WeakSet<Material>();
  // three.js shares the programs by the source of these functions: one program more for the lamps, none for the rest.
  private readonly patch = (shader: WebGLProgramParametersWithUniforms) => {
    this.link(shader);
    shader.fragmentShader = shader.fragmentShader.replace("#include <aomap_fragment>", lit);
  };
  private readonly patchLamp = (shader: WebGLProgramParametersWithUniforms) => {
    this.link(shader);
    shader.fragmentShader = shader.fragmentShader.replace("#include <color_fragment>", lampFace);
  };

  constructor(private readonly lamp: Material) {}

  private link(shader: WebGLProgramParametersWithUniforms): void {
    shader.uniforms.roomLamps = this.lamps;
    shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vRoomPos;").replace("#include <project_vertex>", vertex);
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", `#include <common>${common}`);
  }

  setLamps(room: RoomID, level: number): void {
    this.lamps.value[room === "7.09" ? "x" : "y"] = level;
  }

  lampsOf(room: RoomID): number {
    return this.lamps.value[room === "7.09" ? "x" : "y"];
  }

  setDoor(open: number): void {
    this.lamps.value.z = open;
  }

  /** Makes a material obey the switches; call it before its first use. */
  add<T extends Material>(material: T): T {
    if (!this.patched.has(material) && (material === this.lamp || material instanceof MeshStandardMaterial)) {
      material.onBeforeCompile = material === this.lamp ? this.patchLamp : this.patch;
      this.patched.add(material);
    }
    return material;
  }

  /** All materials under `root`. */
  addAll(root: Object3D): void {
    root.traverse((item) => {
      const { material } = item as { material?: Material | Material[] };
      for (const m of [material ?? []].flat()) this.add(m);
    });
  }
}
