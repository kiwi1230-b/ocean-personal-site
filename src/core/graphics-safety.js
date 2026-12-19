// 只根据这台设备的启动记录做限制，不用显卡厂商推断是否发生过故障。
// 数字越大越保守。1 仍保留高清模型、光照与阴影，只关掉景深和泛光。
export const LEVELS = ['high', 'high', 'medium', 'low', 'static'];
export const EFFECTS = { msaa: '多重采样', shadows: '阴影', bloom: '泛光', dof: '景深' };
export const HISTORY_MS = 30 * 86400000;
// 换了构建且距上次出事满三天才往上试一级。站主频繁发布时，出过事的设备不会每次都再黑一次。
export const RECOVER_MS = 3 * 86400000;
const STATIC = LEVELS.length - 1;
const MANUAL_LIMIT = 2;
const MOBILE_STRIKES = 2; // 手机的流畅已是最后一级 3D，第二次出事才转静态版

// 可见时停在启动中，或可见时启动途中画布中断，算一次事故。切到后台后被系统回收不算。
export function crashed(record) {
  return record?.status === 'starting' || record?.status === 'failed'
    || (record?.status === 'hidden' && record.failed === true);
}

function nextPolicy(previous, version, now, concurrent) {
  const prior = previous?.policy;
  const age = now - previous?.start;
  if (age < 0 || age >= HISTORY_MS) return null;
  if (!concurrent && crashed(previous) && Number.isInteger(previous.level)
    && previous.level >= 0 && previous.level < STATIC && LEVELS[previous.level] === previous.tier) {
    // 仅在明确的首次调用尚未返回时归因。驱动稍后才中断时，不能断定是哪种特效。
    const effect = Object.hasOwn(EFFECTS, previous.active) && previous.effects?.[previous.active]
      ? previous.active : null;
    const off = Array.isArray(previous.off) ? previous.off.filter(key => Object.hasOwn(EFFECTS, key)) : [];
    if (effect && !off.includes(effect)) off.push(effect);
    let level = Math.min(STATIC, previous.level + (effect ? 0 : 1));
    // 微信等环境关闭页面时可能不发任何离页事件。手机先在流畅再试一次，30 天内第二次出事才转静态版。
    const strikes = level === STATIC && previous.mobile === true ? (previous.policy?.strikes || 0) + 1 : 0;
    if (strikes && strikes < MOBILE_STRIKES) level = STATIC - 1;
    return {
      version, level, off, strikes, incident: {
        at: previous.start, step: previous.steps.at(-1)?.[0], from: previous.level, version: previous.version, effect,
      },
    };
  }
  if (!prior || !Number.isInteger(prior.level) || !LEVELS[prior.level] || !Array.isArray(prior.off)
    || prior.off.some(key => !Object.hasOwn(EFFECTS, key))
    || !(now - prior.incident?.at < HISTORY_MS)) return null;
  if (prior.version === version || now - prior.incident.at < RECOVER_MS) return prior;

  // 每个构建只试着恢复一步：静态先回到流畅，再撤销手机的第一次记数、重试单项限制，最后升一级。
  const next = { ...prior, version };
  if (next.level === STATIC) {
    next.level--;
    next.strikes = Math.min(next.strikes || 0, MOBILE_STRIKES - 1);
  } else if (next.strikes) next.strikes = 0;
  else if (next.off.length && (next.incident.effect || next.level === 0)) next.off = next.off.slice(0, -1);
  else if (next.level > 0) next.level--;
  return next.level || next.off.length ? next : null;
}

export function safetyPlan(previous, choice, version, { retry = false, concurrent = false, now = Date.now() } = {}) {
  const policy = nextPolicy(previous, version, now, concurrent);
  const plan = { ...choice, policy, source: 'auto', misses: 0 };
  if (choice.forced) return { ...plan, source: 'url' };
  const failedManual = !concurrent && crashed(previous) && previous.source === 'manual'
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
  // 保护记录实际改变了画面才提示。手机本来就在流畅、只记了一次数时不打扰。
  return { level, tier: LEVELS[level], off, safer: !!policy && (level > LEVELS.indexOf(tier) || off.length > 0) };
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
