/**
 * Wind for swaying leaves and flags (requirement.md v1.40 §10.4). One shared set of shader
 * uniforms: the island writes time and wind once per frame, every `sway` box batch reads them on
 * the GPU, so instanced trees stay one draw call and nothing re-renders.
 */
import { Vector3, type WebGLProgramParametersWithUniforms } from 'three';

export const WIND_UNIFORMS = {
  uWindTime: { value: 0 },
  /** x, z = push towards where the wind blows (scaled by strength); y = strength 0..1. */
  uWind: { value: new Vector3(0.18, 0.18, 0) },
};

export function setWind(time: number, x: number, z: number, strength: number): void {
  WIND_UNIFORMS.uWindTime.value = time;
  WIND_UNIFORMS.uWind.value.set(x, strength, z);
}

/**
 * Gentle motion of its own (M29), on the GPU like the wind: `bob` lifts the whole box a little and
 * back (phase varies slowly across the island, so the parts of one boat move together), `jet` and
 * `flicker` stretch a box up from its base (water springing up, a flame flickering).
 */
function motionCompile(body: string) {
  return (shader: WebGLProgramParametersWithUniforms): void => {
    Object.assign(shader.uniforms, WIND_UNIFORMS);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWindTime;\nuniform vec3 uWind;')
      .replace(
        '#include <project_vertex>',
        `vec4 mvPosition = vec4( transformed, 1.0 );
  vec3 instC = vec3( 0.0 );
  float instH = 1.0;
#ifdef USE_INSTANCING
  mvPosition = instanceMatrix * mvPosition;
  instC = instanceMatrix[3].xyz;
  instH = length( instanceMatrix[1].xyz );
#endif
  float motionPh = instC.x * 0.35 + instC.z * 0.27;
  float motionBase = instC.y - instH * 0.5;
  ${body}
  mvPosition = modelViewMatrix * mvPosition;
  gl_Position = projectionMatrix * mvPosition;`,
      );
  };
}

export const bobCompile = motionCompile('mvPosition.y += sin( uWindTime * 1.6 + motionPh ) * 0.025;');
export const jetCompile = motionCompile(
  'float jetK = 0.45 + 0.55 * ( 0.5 + 0.5 * sin( uWindTime * 2.6 + motionPh * 7.0 ) );\n  mvPosition.y = motionBase + ( mvPosition.y - motionBase ) * jetK;',
);
export const flickerCompile = motionCompile(
  'float flickK = 0.86 + 0.09 * sin( uWindTime * 9.0 + motionPh * 11.0 ) + 0.05 * sin( uWindTime * 15.0 + motionPh * 5.0 );\n  mvPosition.y = motionBase + ( mvPosition.y - motionBase ) * flickK;',
);

/** Bends instanced boxes with the wind: the higher above the ground, the more they move. */
export function swayCompile(shader: WebGLProgramParametersWithUniforms): void {
  Object.assign(shader.uniforms, WIND_UNIFORMS);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nuniform float uWindTime;\nuniform vec3 uWind;')
    .replace(
      '#include <project_vertex>',
      `vec4 mvPosition = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
  mvPosition = instanceMatrix * mvPosition;
#endif
  float swayH = max( mvPosition.y, 0.0 );
  float swayPh = mvPosition.x * 0.9 + mvPosition.z * 0.7;
  float gust = sin( uWindTime * ( 1.2 + 1.4 * uWind.y ) + swayPh ) * 0.6 + sin( uWindTime * 2.9 + swayPh * 1.3 ) * 0.4;
  vec2 dir = uWind.y > 0.0 ? uWind.xz / uWind.y : vec2( 1.0, 0.0 );
  mvPosition.xz += dir * ( uWind.y * ( 0.5 + 0.5 * gust ) ) * swayH * 0.09;
  mvPosition = modelViewMatrix * mvPosition;
  gl_Position = projectionMatrix * mvPosition;`,
    );
}
