// 一些驱动在真正绘制时才为材质生成本机指令。此时首屏仍被海景图覆盖，
// 每次只用原来的几何、实例、灯光和材质试绘少量三角形，不替换任何可见模型。
const PROGRAMS_PER_DRAW = 2;
const FENCE_LIMIT_MS = 1500; // 驱动迟迟不报告完成时，单次最多等这么久
const FENCE_GIVE_UP = 2; // 连续超时这么多次，说明同步对象不可靠，本次启动不再等待

export function createFirstDraw(renderer, scene, camera, target) {
  const tried = new WeakSet();
  return () => {
    let count = 0, pending = false;
    const previous = renderer.getRenderTarget();
    const draw = renderer.renderBufferDirect;
    // 仅本次同步渲染受限。让 Three 完成原有视锥剔除与灯光设置，不遍历或复制整套可见物件。
    renderer.renderBufferDirect = function (view, world, geometry, material, object, group) {
      if (!material.isMeshStandardMaterial) return;
      const program = renderer.properties.get(material).currentProgram ?? material;
      if (tried.has(program)) return;
      if (count === PROGRAMS_PER_DRAW) { pending = true; return; }
      count++;
      tried.add(program);
      const range = geometry.drawRange;
      const { start, count: length } = range;
      const instances = object.count;
      try {
        range.start = Math.max(start, group?.start ?? 0);
        range.count = Math.min(3, length);
        if (object.isInstancedMesh) object.count = Math.min(instances, 1);
        draw.apply(this, arguments);
      } finally {
        if (object.isInstancedMesh) object.count = instances;
        range.start = start;
        range.count = length;
      }
    };
    const shadows = renderer.shadowMap.needsUpdate;
    renderer.shadowMap.needsUpdate = false;
    try {
      renderer.setRenderTarget(target ?? null);
      renderer.render(scene, camera);
    } finally {
      renderer.renderBufferDirect = draw;
      renderer.shadowMap.needsUpdate = shadows;
      renderer.setRenderTarget(previous);
    }
    return !pending;
  };
}

// 首轮绘制期间，上一批尚未画完就继续显示加载画面。用零等待查询，避免驱动积压数帧工作。
export function createStartupFence(gl, onTimeout, clock = () => performance.now()) {
  let sync, sentAt, timeouts = 0;
  function reset() {
    if (sync && !gl.isContextLost()) gl.deleteSync(sync);
    sync = null;
  }
  return {
    reset,
    submit() {
      if (timeouts >= FENCE_GIVE_UP || gl.isContextLost()) return;
      sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      sentAt = clock();
      gl.flush();
    },
    pending() {
      if (!sync) return false;
      if (gl.isContextLost()) { sync = null; return false; }
      if (gl.clientWaitSync(sync, 0, 0) !== gl.TIMEOUT_EXPIRED) timeouts = 0;
      else if (clock() - sentAt < FENCE_LIMIT_MS) return true;
      else {
        // 个别驱动的同步对象可能一直不报告完成。不再等这一批，避免永远停在加载画面。
        timeouts++;
        onTimeout?.();
      }
      reset();
      return false;
    },
  };
}
