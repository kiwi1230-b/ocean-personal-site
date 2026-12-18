// CPU 上按实例数记范围，给 Three 时换成浮点分量数。每个属性最多提交一段。
export function uploadInstances(attribute, first, end) {
  if (end <= first) return;
  const start = first * attribute.itemSize;
  const limit = end * attribute.itemSize;
  // 阴影隔帧更新，网格也可能被裁掉。保留上一次尚未交给显卡的改动，直到 Three 消费后清空。
  const pending = attribute.updateRanges[0];
  if (pending) {
    const last = Math.max(limit, pending.start + pending.count);
    pending.start = Math.min(start, pending.start);
    pending.count = last - pending.start;
  } else {
    attribute.addUpdateRange(start, limit - start);
  }
  attribute.needsUpdate = true;
}

// 实例按槽位递增写入，中间即使有少数未变项也合并上传，避免拆成大量小请求。
export class InstanceChanges {
  constructor(attribute) {
    this.attribute = attribute;
    this.first = -1;
    this.end = 0;
  }

  touch(i) {
    if (this.first < 0) this.first = i;
    this.end = i + 1;
  }

  upload() {
    if (this.first < 0) return;
    uploadInstances(this.attribute, this.first, this.end);
    this.first = -1;
  }
}
