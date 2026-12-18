// 只根据这台设备的启动记录做限制，不用显卡厂商推断是否发生过故障。
// 数字越大越保守。1 仍保留高清模型、光照与阴影，只关掉景深和泛光。
export const LEVELS = ['high', 'high', 'medium', 'low', 'static'];
export const EFFECTS = { msaa: '多重采样', shadows: '阴影', bloom: '泛光', dof: '景深' };
export const HISTORY_MS = 30 * 86400000;
const STATIC = LEVELS.length - 1;
const MANUAL_LIMIT = 2;

function nextPolicy(previous, version, now, concurrent) {
  const prior = previous?.policy;
  const age = now - previous?.start;
  if (age < 0 || age >= HISTORY_MS) return null;
  if (!concurrent && previous?.status === 'starting' && Number.isInteger(previous.level)
    && previous.level >= 0 && previous.level < STATIC && LEVELS[previous.level] === previous.tier) {
    // 仅在明确的首次调用尚未返回时归因。驱动稍后才中断时，不能断定是哪种特效。
    const effect = Object.hasOwn(EFFECTS, previous.active) && previous.effects?.[previous.active]
      ? previous.active : null;
    const off = Array.isArray(previous.off) ? previous.off.filter(key => Object.hasOwn(EFFECTS, key)) : [];
    if (effect && !off.includes(effect)) off.push(effect);
    const level = Math.min(STATIC, previous.level + (effect ? 0 : 1));
    return {
      version, level, off, incident: {
        at: previous.start, step: previous.steps.at(-1)?.[0], from: previous.level, version: previous.version, effect,
      },
    };
  }
  if (!prior || !Number.isInteger(prior.level) || !LEVELS[prior.level] || !Array.isArray(prior.off)
    || prior.off.some(key => !Object.hasOwn(EFFECTS, key))
    || !(now - prior.incident?.at < HISTORY_MS)) return null;
  if (prior.version === version) return prior;

  // 每个构建只试着恢复一步。最近一次属于单项限制时，先重新试这一项。
  const next = { ...prior, version };
  if (next.off.length && (next.incident.effect || next.level === 0)) next.off = next.off.slice(0, -1);
  else if (next.level > 0) next.level--;
  return next.level || next.off.length ? next : null;
}

export function safetyPlan(previous, choice, version, { retry = false, concurrent = false, now = Date.now() } = {}) {
  const policy = nextPolicy(previous, version, now, concurrent);
  const plan = { ...choice, policy, source: 'auto', misses: 0 };
  if (choice.forced) return { ...plan, source: 'url' };
  const failedManual = !concurrent && previous?.status === 'starting' && previous.source === 'manual'
    && previous.tier === choice.preference && now - previous.start < HISTORY_MS;
  if (choice.preference !== 'auto') {
    plan.misses = failedManual ? (previous.misses || 0) + 1 : 0;
    if (plan.misses < MANUAL_LIMIT) return { ...plan, source: 'manual' };
    plan.forget = true;
    plan.preference = 'auto';
  }
  if (policy?.level === STATIC) {
    if (!retry) return { ...plan, static: true };
    return { ...plan, policy: { ...policy, level: STATIC - 1 }, source: 'retry' };
  }
  return plan;
}

export function safeProfile(tier, plan) {
  const policy = plan?.source === 'auto' || plan?.source === 'retry' ? plan.policy : null;
  const level = Math.max(LEVELS.indexOf(tier), policy?.level ?? 0);
  const off = policy?.off || [];
  return { level, tier: LEVELS[level], off, safer: !!policy };
}

// Web Locks 在进程崩溃后由浏览器释放。并行打开的第二个页面不把正在启动的第一个页面判成事故。
export async function reserveLaunch() {
  if (!navigator.locks?.request) return {};
  return new Promise(resolve => {
    navigator.locks.request('ocean-graphics-start', { ifAvailable: true }, lock => {
      if (!lock) return resolve({ concurrent: true });
      return new Promise(release => resolve({ release }));
    }).catch(() => resolve({}));
  });
}
