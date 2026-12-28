import { type CustomLayerInterface, type CustomRenderMethodInput, type Map as MapLibre, MercatorCoordinate } from 'maplibre-gl';
import { buildModel, hexToRgb, type ModelKind, STRIDE } from './models.ts';
import type { Theme } from './theme.ts';

/** One bus or railway car to draw this frame. */
export interface Car {
  kind: ModelKind;
  color: string;
  front: boolean;
  back: boolean;
  lon: number;
  lat: number;
  heading: number;
  scale: number;
  theme: Theme;
}

const VERTEX = `#version 300 es
uniform mat4 u_matrix;
uniform vec2 u_heading; // sin, cos
in vec3 a_position;
in vec3 a_normal;
in vec4 a_color;
in float a_glow;
out vec4 v_color;
void main() {
  gl_Position = u_matrix * vec4(a_position, 1.0);
  // Normal in east, north, up, lit from above and the south-west.
  vec3 n = normalize(a_normal);
  vec3 world = vec3(n.x * u_heading.x - n.y * u_heading.y, n.x * u_heading.y + n.y * u_heading.x, n.z);
  float lit = 0.62 + 0.42 * max(0.0, dot(world, normalize(vec3(-0.4, -0.5, 0.9))));
  v_color = vec4(a_color.rgb * mix(lit, 1.0, a_glow), a_color.a);
}`;

const FRAGMENT = `#version 300 es
precision mediump float;
in vec4 v_color;
out vec4 color;
void main() { color = vec4(v_color.rgb * v_color.a, v_color.a); }`;

interface Buffers {
  solid: WebGLVertexArrayObject;
  solidCount: number;
  light: WebGLVertexArrayObject;
  lightCount: number;
}

function multiply(a: ArrayLike<number>, b: number[]): Float32Array {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += a[k * 4 + r]! * b[c * 4 + k]!;
      out[c * 4 + r] = sum;
    }
  }
  return out;
}

/** Draws the 3D vehicles inside the map's own scene, so buildings can hide them. */
export class VehicleLayer implements CustomLayerInterface {
  readonly id = 'vehicles-3d';
  readonly type = 'custom' as const;
  readonly renderingMode = '3d' as const;
  private gl: WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private uniforms: { matrix: WebGLUniformLocation | null; heading: WebGLUniformLocation | null } | null = null;
  private models = new Map<string, Buffers>();

  /** `cars` is asked on every frame, so vehicles and camera never drift apart. */
  constructor(private readonly cars: () => Car[]) {}

  onAdd(_map: MapLibre, context: WebGLRenderingContext | WebGL2RenderingContext) {
    const gl = context as WebGL2RenderingContext;
    const program = gl.createProgram()!;
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.error('3D vehicles unavailable:', gl.getProgramInfoLog(program));
      return;
    }
    this.gl = gl;
    this.program = program;
    this.models.clear();
    this.uniforms = {
      matrix: gl.getUniformLocation(program, 'u_matrix'),
      heading: gl.getUniformLocation(program, 'u_heading'),
    };
  }

  private upload(data: Float32Array): WebGLVertexArrayObject {
    const gl = this.gl!;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    let offset = 0;
    for (const [name, size] of [['a_position', 3], ['a_normal', 3], ['a_color', 4], ['a_glow', 1]] as const) {
      const location = gl.getAttribLocation(this.program!, name);
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, size, gl.FLOAT, false, STRIDE * 4, offset * 4);
      offset += size;
    }
    gl.bindVertexArray(null);
    return vao;
  }

  private model({ kind, color, front, back, theme }: Car): Buffers {
    const key = `${kind}${color}${front}${back}${theme}`;
    let model = this.models.get(key);
    if (!model) {
      const { solid, light } = buildModel(kind, hexToRgb(color), { front, back }, theme);
      model = {
        solid: this.upload(solid), solidCount: solid.length / STRIDE,
        light: this.upload(light), lightCount: light.length / STRIDE,
      };
      this.models.set(key, model);
    }
    return model;
  }

  render(_context: WebGLRenderingContext | WebGL2RenderingContext, input: CustomRenderMethodInput) {
    const { gl, program, uniforms } = this;
    if (!gl || !program || !uniforms) return;
    const cars = this.cars();
    if (cars.length === 0) return;
    const camera = input.defaultProjectionData.mainMatrix as ArrayLike<number>;

    const placed = cars.map((car) => {
      const at = MercatorCoordinate.fromLngLat([car.lon, car.lat]);
      const metre = at.meterInMercatorCoordinateUnits() * car.scale;
      const sin = Math.sin((car.heading * Math.PI) / 180);
      const cos = Math.cos((car.heading * Math.PI) / 180);
      const matrix = multiply(camera, [
        sin * metre, -cos * metre, 0, 0,
        -cos * metre, -sin * metre, 0, 0,
        0, 0, metre, 0,
        at.x, at.y, 0, 1,
      ]);
      return { model: this.model(car), matrix, sin, cos };
    });

    gl.useProgram(program);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    const draw = (part: 'solid' | 'light') => {
      for (const { model, matrix, sin, cos } of placed) {
        gl.uniformMatrix4fv(uniforms.matrix, false, matrix);
        gl.uniform2f(uniforms.heading, sin, cos);
        gl.bindVertexArray(model[part]);
        gl.drawArrays(gl.TRIANGLES, 0, part === 'solid' ? model.solidCount : model.lightCount);
      }
    };
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    draw('solid');
    gl.enable(gl.BLEND);
    // Light adds up at night; by day the same shape is a shadow that darkens.
    gl.blendFunc(gl.ONE, cars[0]!.theme === 'night' ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    draw('light');
    gl.depthMask(true);
    gl.bindVertexArray(null);
  }
}
