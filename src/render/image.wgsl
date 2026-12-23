@group(0) @binding(0) var image: texture_2d<f32>;
@group(0) @binding(1) var<storage, read> lut: array<vec4f>;
@group(0) @binding(2) var<uniform> size: vec4u;

@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(f32(i & 1u) * 4.0 - 1.0, f32(i >> 1u) * 4.0 - 1.0, 0.0, 1.0);
}

// core/lut.ts の sample と同じ四面体補間
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let n = size.x;
  let p = textureLoad(image, vec2i(pos.xy), 0).rgb * f32(n - 1u);
  let cell = min(vec3u(p), vec3u(n - 2u));
  let f = p - vec3f(cell);
  let stride = vec3u(1u, n, n * n);
  let base = dot(cell, stride);

  let hi = max(f.r, max(f.g, f.b));
  let lo = min(f.r, min(f.g, f.b));
  let mid = f.r + f.g + f.b - hi - lo;
  // いちばん大きい成分から順にたどる（同じ値のときも必ず別の成分を選ぶ）
  let first = select(select(2u, 1u, f.g >= f.b), 0u, f.r >= f.g && f.r >= f.b);
  let last = select(select(0u, 1u, f.g < f.r), 2u, f.b <= f.g && f.b <= f.r);
  var far = last;
  if (far == first) { far = (first + 1u) % 3u; }
  let i1 = base + stride[first];
  let i3 = base + 1u + n + n * n;
  let i2 = i3 - stride[far];
  let c = lut[base].rgb * (1.0 - hi) + lut[i1].rgb * (hi - mid) + lut[i2].rgb * (mid - lo) + lut[i3].rgb * lo;
  return vec4f(c, 1.0);
}
