// 在本地 ?debug&freeze 下逐镜头调用。只读已链接程序，不进网站的运行时代码。
// const { auditPrograms } = await import('/tools/perf/shader-audit.js');
// await __ocean.modelsReady; __ocean.frame(0); console.table(auditPrograms(__ocean.renderer));
export function auditPrograms(renderer) {
  const gl = renderer.getContext();
  const columns = new Map([
    [gl.FLOAT_MAT2, 2], [gl.FLOAT_MAT2x3, 2], [gl.FLOAT_MAT2x4, 2],
    [gl.FLOAT_MAT3, 3], [gl.FLOAT_MAT3x2, 3], [gl.FLOAT_MAT3x4, 3],
    [gl.FLOAT_MAT4, 4], [gl.FLOAT_MAT4x2, 4], [gl.FLOAT_MAT4x3, 4],
  ]);
  const samplers = new Set([
    gl.SAMPLER_2D, gl.SAMPLER_CUBE, gl.SAMPLER_3D, gl.SAMPLER_2D_ARRAY,
    gl.SAMPLER_2D_SHADOW, gl.SAMPLER_CUBE_SHADOW, gl.SAMPLER_2D_ARRAY_SHADOW,
    gl.INT_SAMPLER_2D, gl.INT_SAMPLER_3D, gl.INT_SAMPLER_CUBE, gl.INT_SAMPLER_2D_ARRAY,
    gl.UNSIGNED_INT_SAMPLER_2D, gl.UNSIGNED_INT_SAMPLER_3D, gl.UNSIGNED_INT_SAMPLER_CUBE, gl.UNSIGNED_INT_SAMPLER_2D_ARRAY,
  ]);
  const slots = info => info.size * (columns.get(info.type) || 1);
  const sum = list => list.reduce((n, item) => n + slots(item), 0);
  return renderer.info.programs.filter(p => p.program).map(p => {
    const program = p.program;
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return { id: p.id, name: p.name, ok: false };
    const attrs = Array.from({ length: gl.getProgramParameter(program, gl.ACTIVE_ATTRIBUTES) },
      (_, i) => gl.getActiveAttrib(program, i));
    const uniforms = Array.from({ length: gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) },
      (_, i) => gl.getActiveUniform(program, i));
    // mat4 占四槽。检查最大位置，不能只数变量名。
    const attributes = Math.max(0, ...attrs.map(a => gl.getAttribLocation(program, a.name) + slots(a)));
    const textures = sum(uniforms.filter(u => samplers.has(u.type)));
    // 所有活动 uniform 合并后逐个按向量向上取整，作为每个阶段用量的保守上界。
    const vectors = sum(uniforms);
    const highp = [p.vertexShader, p.fragmentShader].every(shader => {
      const source = gl.getShaderSource(shader);
      return ['float', 'int', 'sampler2D'].every(type => source.includes('precision highp ' + type + ';'));
    });
    const ok = highp && attributes <= 16 && textures <= 16 && vectors <= 224;
    return { id: p.id, name: p.name, attributes, textures, vectors, highp, ok };
  });
}
