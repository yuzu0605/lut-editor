struct Frame {
  viewProj: mat4x4f,
  right: vec3f, focus: f32,
  up: vec3f, pointRadius: f32,
  viewport: vec2f, focal: f32, dpr: f32,
}
@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(1) var<storage, read> lut: array<vec4f>;

const QUAD = array(vec2f(-1, -1), vec2f(1, -1), vec2f(1, 1), vec2f(-1, -1), vec2f(1, 1), vec2f(-1, 1));

// core/space.ts の rgbToWorld と同じ
fn toWorld(rgb: vec3f) -> vec3f {
  let p = rgb - 0.5;
  return vec3f((p.b - p.g) * 0.70710678, (p.r + p.g + p.b) * 0.57735027, (p.g + p.b - 2.0 * p.r) * 0.40824829);
}

// ---- 点 ----

struct PointOut {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
  @location(1) @interpolate(flat) color: vec3f,
  @location(2) @interpolate(flat) pixels: f32,
  @location(3) @interpolate(flat) dim: f32,
}

@vertex fn point_vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> PointOut {
  let p = lut[i];
  var pos = frame.viewProj * vec4f(toWorld(p.rgb), 1.0);
  // 影響を受ける点は大きく、受けない点は小さく
  let size = frame.pointRadius * mix(1.0, 0.62 + 0.85 * smoothstep(0.0, 0.8, p.w), frame.focus);
  let pixels = max(size * frame.focal / pos.w, 0.8 * frame.dpr) + 0.75;
  var out: PointOut;
  out.uv = QUAD[v] * pixels;
  pos += vec4f(out.uv * 2.0 / frame.viewport * pos.w, 0.0, 0.0);
  out.pos = pos;
  out.color = p.rgb;
  out.pixels = pixels - 0.75;
  out.dim = frame.focus * (1.0 - smoothstep(0.0, 0.25, p.w));
  return out;
}

@fragment fn point_fs(in: PointOut) -> @location(0) vec4f {
  let d = length(in.uv);
  let coverage = clamp(in.pixels + 0.5 - d, 0.0, 1.0);
  if (coverage <= 0.0) { discard; }
  let q = clamp(d / in.pixels, 0.0, 1.0);
  // 色そのものはほぼ変えず、ふちだけで丸みを出す。黒い点が背景に沈まないよう、暗い色はふちを明るくする
  let luma = dot(in.color, vec3f(0.3, 0.55, 0.15));
  let edge = smoothstep(0.62, 1.0, q);
  var c = in.color * (1.0 - 0.26 * edge * smoothstep(0.0, 0.3, luma));
  c += vec3f(0.24) * edge * (1.0 - smoothstep(0.0, 0.28, luma));
  c = mix(c, vec3f(0.112, 0.112, 0.116), in.dim * 0.38);
  return vec4f(c, coverage);
}

// 手の関節。位置はLUTと同じ座標で入っている
@vertex fn joint_vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> PointOut {
  let p = lut[i];
  var pos = frame.viewProj * vec4f(toWorld(p.rgb), 1.0);
  let pixels = p.w * frame.focal / max(pos.w, 0.05) + 0.75;
  var out: PointOut;
  if (p.w <= 0.0 || pos.w < 0.05) { out.pos = vec4f(0.0, 0.0, 2.0, 1.0); return out; }
  out.uv = QUAD[v] * pixels;
  pos += vec4f(out.uv * 2.0 / frame.viewport * pos.w, 0.0, 0.0);
  out.pos = pos;
  out.color = vec3f(0.9);
  out.pixels = pixels - 0.75;
  out.dim = 0.0;
  return out;
}

// ---- 線 ----

struct LineOut {
  @builtin(position) pos: vec4f,
  @location(0) color: vec4f,
  @location(1) offset: f32,
  @location(2) @interpolate(flat) halfWidth: f32,
}

@vertex fn line_vs(@builtin(vertex_index) v: u32, @location(0) line: vec3u) -> LineOut {
  let corner = QUAD[v];
  let ca = lut[line.x].rgb;
  let cb = lut[line.y].rgb;
  let a = frame.viewProj * vec4f(toWorld(ca), 1.0);
  let b = frame.viewProj * vec4f(toWorld(cb), 1.0);
  var out: LineOut;
  if (min(a.w, b.w) < 0.05) { out.pos = vec4f(0.0, 0.0, 2.0, 1.0); return out; }
  let sa = a.xy / a.w * frame.viewport * 0.5;
  let sb = b.xy / b.w * frame.viewport * 0.5;
  let along = sb - sa;
  let len = length(along);
  let dir = select(vec2f(1.0, 0.0), along / len, len > 1e-4);
  let atB = corner.x > 0.0;
  var pos = select(a, b, atB);
  let c = select(ca, cb, atB);
  var alpha = 0.16; var width = 0.5;                                   // 元の立方体の枠
  var tint = vec3f(1.0);
  if (line.z == 1u) { alpha = 0.10; tint = mix(c, vec3f(1.0), 0.45); width = 0.45; }
  if (line.z == 2u) { alpha = 0.42; tint = mix(c, vec3f(1.0), 0.35); width = 0.6; }
  if (line.z == 3u) { alpha = 0.85; tint = mix(c, vec3f(1.0), 0.25); width = 0.85; }
  if (line.z == 4u) { alpha = 0.95; tint = vec3f(0.86); width = 1.6; }  // 手の骨
  if (line.z == 5u) { alpha = 0.3; tint = vec3f(0.86); width = 1.6; }   // 点の奥に隠れた手の骨
  out.halfWidth = width * frame.dpr;
  let reach = out.halfWidth + 0.75;
  let normal = vec2f(-dir.y, dir.x);
  pos += vec4f(normal * corner.y * reach * 2.0 / frame.viewport * pos.w, 0.0, 0.0);
  out.pos = pos;
  out.offset = corner.y * reach;
  out.color = vec4f(tint, alpha);
  return out;
}

@fragment fn line_fs(in: LineOut) -> @location(0) vec4f {
  return vec4f(in.color.rgb, in.color.a * clamp(in.halfWidth + 0.5 - abs(in.offset), 0.0, 1.0));
}

// ---- 印（選択・ホバー） ----

struct MarkerOut {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
  @location(1) @interpolate(flat) color: vec3f,
  @location(2) @interpolate(flat) radius: f32,
  @location(3) @interpolate(flat) style: f32,
}

@vertex fn marker_vs(@builtin(vertex_index) v: u32, @location(0) at: vec4f, @location(1) style: vec4f) -> MarkerOut {
  var pos = frame.viewProj * vec4f(toWorld(at.rgb), 1.0);
  var out: MarkerOut;
  out.uv = QUAD[v] * (at.w + 4.0 * frame.dpr);
  pos += vec4f(out.uv * 2.0 / frame.viewport * pos.w, 0.0, 0.0);
  out.pos = pos;
  out.color = at.rgb;
  out.radius = at.w;
  out.style = style.x;
  return out;
}

fn band(d: f32, center: f32, half: f32) -> f32 {
  return clamp(half + 0.5 - abs(d - center), 0.0, 1.0);
}

@fragment fn marker_fs(in: MarkerOut) -> @location(0) vec4f {
  let d = length(in.uv);
  let px = frame.dpr;
  let thin = in.style == 1.0;
  let line = band(d, in.radius, select(0.95, 0.55, thin) * px);
  let shadow = band(d, in.radius, select(2.0, 1.4, thin) * px) * 0.55;
  // 中は、隠れていても見えるように点の色で塗る
  let fill = clamp(in.radius - 2.5 * px + 0.5 - d, 0.0, 1.0) * select(1.0, 0.0, thin);
  if (max(line, max(shadow, fill)) <= 0.0) { discard; }
  var c = vec4f(0.0, 0.0, 0.0, shadow);
  c = mix(c, vec4f(in.color, 1.0), fill);
  c = mix(c, vec4f(1.0, 1.0, 1.0, 1.0), line);
  return c;
}
