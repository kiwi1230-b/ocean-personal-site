// 手机高清按模型已有的沿途使用区间管理显存。只管理预上传，不改变可见性或模型精度。
const LEAD = 48; // 在进入必需范围之前预热，快速前进时也有余量
const RETURN = 17; // 倒游时提前把原图传回显卡
const MARGIN = 8; // 两端都多留一段，避免边界往返时重复释放

// 镜头始终朝前，水面也能看到远处的珊瑚。只有按海域出现的漫游生物可以延后预热。
// 同种模型在多片海域出现时，保留从第一次到最后一次之间的全部贴图。
export function textureSpan(ranges, roams) {
  if (!ranges.length) return null;
  return {
    start: roams ? Math.min(...ranges.map(([from]) => from)) - LEAD : -Infinity,
    end: Math.max(...ranges.map(([, to]) => to)) + RETURN,
  };
}

function release(group) {
  // 只归还 WebGL 资源，原图还在。瞬移到模型前时 Three 也能直接重新上传。
  for (const texture of group.textures) texture.dispose();
  group.next = 0;
  group.away = true;
}

export function createTextureWindow(renderer) {
  const groups = [];
  return {
    register(textures, { start, end }, distance) {
      if (!textures.size) return true;
      const warm = distance >= start && distance <= end;
      groups.push({ textures: [...textures], start, end, away: !warm, next: warm ? textures.size : 0 });
      return warm;
    },
    update(distance, idle) {
      for (const group of groups) {
        const { textures, start, end } = group;
        if (distance < start || distance > end) {
          if (!group.away && (distance < start - MARGIN || distance > end + MARGIN)) release(group);
          continue;
        }
        // 即使预热队列正忙，跳转后首次绘制也可能已经直接上传贴图。
        group.away = false;
        if (idle && group.next < textures.length) {
          renderer.initTexture(textures[group.next++]);
          idle = false;
        }
      }
    },
    release() {
      // 必须在旧画布失效时解除旧纹理的释放监听，避免在新上下文里删除旧句柄。
      for (const group of groups) release(group);
    },
  };
}
