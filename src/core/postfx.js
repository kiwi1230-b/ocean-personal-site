// 后期：景深（高画质）、环境遮蔽（高画质）、泛光（高/中画质）、统一调色（有后期时都开）
import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { LOOK_ON, CINE } from './look.js';
import { shared } from './env.js';
import { LENS_GLSL } from './lens.js';
import { preparePostMaterials } from './startup-materials.js';
import { startup } from './startup-trace.js';

const SCENE_SAMPLES = 4;
const PHONE_SAMPLES = 2;
// 泛光会把单个无效像素放大成一条白线。Windows 经 Direct3D 运行时 isnan() 可能漏判，按位检查全部通道。
const SANITIZE_GLSL = /* glsl */ `
  bool invalid(vec4 c) {
    return any(greaterThanEqual(floatBitsToUint(c) & 0x7fffffffu, uvec4(0x7f800000u)));
  }
  vec4 cleanColor(vec4 c) {
    if (invalid(c)) c = textureLod(tDiffuse, vUv + vec2(0.002, 0.0), 0.0);
    if (invalid(c)) c = vec4(0.0, 0.0, 0.0, 1.0);
    return clamp(c, 0.0, 16.0);
  }`;

const DofShader = {
  defines: { DOF_TAPS: LOOK_ON ? CINE.dofTaps : 16 }, // 模糊采样数
  uniforms: {
    tDiffuse: { value: null },
    tDepth: { value: null },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uNear: { value: 0.1 },
    uFar: { value: 400 },
    uFocus: { value: 14 }, // 清晰距离
    uRange: { value: 50 }, // 超过清晰距离多远后达到最大模糊
    uMaxBlur: { value: 6 }, // 最大模糊半径（像素）
    uJitter: { value: 0 }, // 采样图案逐像素转一个随机角度的程度（模糊半径大时把斑点打散成细颗粒；0 = 不转）
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform sampler2D tDepth;
    uniform vec2 uResolution; uniform float uNear; uniform float uFar;
    uniform float uFocus; uniform float uRange; uniform float uMaxBlur; uniform float uJitter;
    varying vec2 vUv;
    ${SANITIZE_GLSL}
    float linDepth(vec2 uv) {
      float z = textureLod(tDepth, uv, 0.0).x * 2.0 - 1.0;
      return (2.0 * uNear * uFar) / max(uFar + uNear - z * (uFar - uNear), 1e-6);
    }
    float coc(float z) {
      float far = clamp((z - uFocus) / max(uRange, 1e-6), 0.0, 1.0);
      float near = clamp((uFocus * 0.3 - z) / max(uFocus * 0.3, 1e-6), 0.0, 1.0) * 0.7;
      return max(far, near);
    }
    void main() {
      float c = coc(linDepth(vUv));
      vec4 col = texture2D(tDiffuse, vUv);
      if (c < 0.02) { gl_FragColor = cleanColor(col); return; }
      float total = 1.0;
      float r = c * uMaxBlur;
      float rot = uJitter * 6.2831 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      // 黄金角接近 3/8 圈。每 8 点循环移位，让相邻像素同时读取的纹理位置更近。
      // 只调整访问顺序，仍用原来的随机转角、半径、深度与颜色权重。
      // 3 × 3 ≡ 1 (mod 8)，转一个扇区要反向移三步。加一圈后取整，避免负数。
      int shift = 3 * int(8.5 - rot * (8.0 / 6.2831));
      for (int i = 0; i < DOF_TAPS; i++) {
        #if DOF_TAPS % 8 == 0
          float tap = float((i & ~7) + ((i + shift) & 7));
        #else
          float tap = float(i);
        #endif
        float a = tap * 2.39996 + rot;
        float rr = sqrt((tap + 0.5) / float(DOF_TAPS));
        vec2 uv = vUv + vec2(cos(a), sin(a)) * rr * r / max(uResolution, vec2(1.0));
        float w = max(0.15, coc(linDepth(uv)));
        col += textureLod(tDiffuse, uv, 0.0) * w;
        total += w;
      }
      gl_FragColor = cleanColor(col / total);
    }`,
};

class DofPass extends ShaderPass {
  render(renderer, writeBuffer, readBuffer, deltaTime, maskActive) {
    this.uniforms.tDepth.value = readBuffer.depthTexture;
    super.render(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
  }
}

// 环境遮蔽只该作用于实心物体：光束、气泡、水母等半透明物体和背景穹顶不参与计算，否则会在它们边缘算出黑边
class SolidOnlyGTAOPass extends GTAOPass {
  _overrideVisibility() {
    super._overrideVisibility();
    this.scene.traverse((o) => {
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      if (o.visible && (o.userData.noAO || mats.some((m) => m?.transparent))) {
        o.visible = false;
        this._visibilityCache.push(o); // 渲染完后由父类恢复显示
      }
    });
  }
}

const SanitizeShader = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: DofShader.vertexShader,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    varying vec2 vUv;
    ${SANITIZE_GLSL}
    void main() {
      gl_FragColor = cleanColor(texture2D(tDiffuse, vUv));
    }`,
};

// 全屏后期与直接绘制共用同一段 sRGB 调色，色散和颗粒只在全屏后期中计算。
const GRADE_GLSL = /* glsl */ `
  float lum = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(vec3(lum), c, uSaturation);
  c = (c - 0.5) * uContrast + 0.5;
  // 冷暖分离：暗部偏青蓝、亮部偏暖白
  c += uShadowTint * (1.0 - lum) * (1.0 - lum) * uTintAmount;
  c += uHighlightTint * lum * lum * uTintAmount;
  // 暗角：四周略暗，把视线收向画面中心
  float d = distance(vUv, vec2(0.5));
  c *= 1.0 - uVignette * smoothstep(0.35, 0.85, d);`;

const GradeShader = {
  defines: LOOK_ON ? { CINE_LOOK: '' } : {}, // 色散和胶片颗粒只在试验画面（core/look.js）里编译进去
  uniforms: {
    tDiffuse: { value: null },
    uLens: { value: 0 },
    uSaturation: { value: 1 },
    uContrast: { value: 1 },
    uShadowTint: { value: new THREE.Color() },
    uHighlightTint: { value: new THREE.Color() },
    uTintAmount: { value: 0 },
    uVignette: { value: 0 },
    uChroma: { value: 0 }, // 色散幅度
    uGrain: { value: 0 }, // 胶片颗粒强度
    uGrainSize: { value: 1 }, // 一粒颗粒占几个屏幕像素
    uSeed: { value: 0 }, // 颗粒图案的随机种子（每秒换 24 次）
  },
  vertexShader: DofShader.vertexShader,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uSaturation; uniform float uContrast; uniform float uTintAmount; uniform float uVignette;
    uniform vec3 uShadowTint; uniform vec3 uHighlightTint;
    uniform float uChroma; uniform float uGrain; uniform float uGrainSize; uniform float uSeed;
    varying vec2 vUv;
    ${LENS_GLSL}
    vec3 screenColor(vec2 uv) {
      vec4 c = texture2D(tDiffuse, uv);
      #ifdef COMBINE_OUTPUT
        #ifdef TONE_MAPPING
          c.rgb = toneMapping(c.rgb);
        #endif
        c = linearToOutputTexel(c);
      #endif
      return c.rgb;
    }
    void main() {
      vec2 uv = lensUV(vUv);
      vec3 c = screenColor(uv);
      #ifdef CINE_LOOK
        // 色散：越靠画面边缘，红蓝两色错开越多（像老镜头）
        vec2 off = (vUv - 0.5) * dot(vUv - 0.5, vUv - 0.5) * 4.0 * uChroma;
        c.r = screenColor(uv + off).r;
        c.b = screenColor(uv - off).b;
      #endif
      ${GRADE_GLSL}
      #ifdef CINE_LOOK
        // 胶片颗粒：暗部明显、亮部轻
        float n = fract(sin(dot(floor(gl_FragCoord.xy / uGrainSize) + uSeed, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
        c += n * uGrain * (1.0 - 0.5 * lum);
      #endif
      gl_FragColor = vec4(clamp(lensScatter(c, vUv), 0.0, 1.0), 1.0);
    }`,
};

// —— 后期参数 ——
const GRADE = {
  saturation: 0.86, // 整体饱和度（1 = 不变）：压掉一点"荧光感"
  contrast: 1.1, // 对比度（1 = 不变）
  shadowTint: '#0a3a55', // 暗部染色
  highlightTint: '#fff2d8', // 亮部染色
  tintAmount: 0.1, // 染色强度
  vignette: 0.28, // 暗角强度
};
const DOF = { focus: 14, range: 50, blur: 6 }; // 景深：清晰距离 / 超过清晰距离多远后达到最大模糊 / 最大模糊半径（像素）
const AO = { radius: 0.8, thickness: 1.5, intensity: 0.9 }; // 环境遮蔽：物体交接处、缝隙变暗，增加体积感
const BLOOM = { strength: 0.35, radius: 0.5, threshold: 0.88 }; // 泛光：亮处（光斑、阳光、发光水母）微微溢出

const directSize = { value: new THREE.Vector2() };
const graded = new WeakSet();
const tint = (hex) => new THREE.Color(hex).toArray().map((c) => c.toFixed(7)).join(', ');
const DIRECT_OUTPUT = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  {
    vec3 c = gl_FragColor.rgb;
    vec2 vUv = gl_FragCoord.xy / max(uDirectSize, vec2(1.0));
    float uSaturation = mix(${GRADE.saturation}, ${CINE.saturation}, uDirectCine);
    float uContrast = mix(${GRADE.contrast}, ${CINE.contrast}, uDirectCine);
    float uVignette = mix(${GRADE.vignette}, ${CINE.vignette}, uDirectCine);
    const vec3 uShadowTint = vec3(${tint(GRADE.shadowTint)});
    const vec3 uHighlightTint = vec3(${tint(GRADE.highlightTint)});
    const float uTintAmount = ${GRADE.tintAmount};
    ${GRADE_GLSL}
    gl_FragColor.rgb = clamp(c, 0.0, 1.0);
  }`;

// 直出时仍添加调色，保留原来的摆尾、焦散等材质补丁。共享材质只处理一次。
export function applyDirectGrade(object) {
  object.traverse(({ material }) => {
    if (!material) return;
    for (const mat of Array.isArray(material) ? material : [material]) {
      if (graded.has(mat)) continue;
      graded.add(mat);
      const patch = mat.onBeforeCompile;
      const key = mat.customProgramCacheKey();
      mat.customProgramCacheKey = () => `direct-${key}`;
      mat.onBeforeCompile = (shader, renderer) => {
        patch.call(mat, shader, renderer);
        shader.uniforms.uDirectSize = directSize;
        shader.uniforms.uDirectCine = shared.uCine;
        shader.uniforms.uDirectFog = shared.uFogColor;
        // 直出时 three 默认最后叠 sRGB 雾。改用线性水色，先吸收和混雾，再统一映射到屏幕。
        const fog = '#include <fog_fragment>';
        const hasFog = shader.fragmentShader.includes(fog);
        const linearFog = THREE.ShaderChunk.fog_fragment.replace(/\bfogColor\b/g, 'uDirectFog');
        shader.fragmentShader = 'uniform vec2 uDirectSize; uniform float uDirectCine; uniform vec3 uDirectFog;\n' +
          shader.fragmentShader.replace('#include <tonemapping_fragment>', '')
            .replace('#include <colorspace_fragment>', hasFog ? '' : DIRECT_OUTPUT)
            .replace(fog, linearFog + DIRECT_OUTPUT);
      };
      mat.needsUpdate = true;
    }
  });
}

function sceneBuffer(x, y, quality, samples) {
  return new THREE.WebGLRenderTarget(x, y, {
    type: THREE.HalfFloatType, samples, resolveDepthBuffer: quality.dof,
    depthTexture: quality.dof ? new THREE.DepthTexture(x, y) : null,
  });
}

// 小画布能通过不代表整屏也能分配。检查正式颜色和深度缓冲，成功后直接复用，不多建一套。
function trySceneBuffer(renderer, quality, size, samples) {
  const gl = renderer.getContext();
  const target = sceneBuffer(size.x, size.y, quality, samples);
  const previous = renderer.getRenderTarget();
  let valid = false;
  try {
    renderer.setRenderTarget(target);
    valid = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  } catch { /* 释放未完成的缓冲，再尝试更低的采样数 */ }
  finally {
    renderer.setRenderTarget(previous);
    if (!valid) target.dispose();
  }
  return valid ? target : null;
}

// 细海草和船舵的辐条需要抗锯齿。手机优先用两次采样，不支持时再试四次或单次。
function createSceneBuffer(renderer, quality, size) {
  const gl = renderer.getContext();
  if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) return null;
  const supported = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES);
  // 只往下尝试。手机支持两次采样但分配失败时，不再申请更大的四次采样缓冲。
  const order = quality.msaa === false ? [0] : quality.mobile && supported?.includes(PHONE_SAMPLES)
    ? [PHONE_SAMPLES, 0] : [SCENE_SAMPLES, PHONE_SAMPLES, 0];
  for (const n of order) {
    if (n && !supported?.includes(n)) continue;
    const allocate = () => trySceneBuffer(renderer, quality, size, n);
    const target = n && startup ? startup.effect('msaa', allocate) : allocate();
    if (target) return target;
    if (gl.isContextLost()) break;
  }
  return null;
}

export function createPostFX(renderer, scene, camera, quality, dust) {
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const sceneTarget = quality.dof || quality.ao || quality.bloom ? createSceneBuffer(renderer, quality, size) : null;
  if (!sceneTarget) {
    quality.dof = quality.ao = quality.bloom = false;
    scene.onBeforeRender = () => renderer.getDrawingBufferSize(directSize.value);
    applyDirectGrade(scene);
    return null;
  }
  quality.msaa = !!sceneTarget.samples;
  // 只有场景需要多重采样和深度。泛光会回写输入，不能直接让它往多采样目标上画。
  const first = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, depthBuffer: false });
  // 高档色散要在已映射到 sRGB 的邻近像素间插值，换成先插值再映射会改变轮廓颜色。
  const output = quality.tier === 'high' && LOOK_ON ? new OutputPass() : null;
  // OutputPass 使用 RawShaderMaterial，Three 不会像其他材质一样补全精度声明。
  if (output) {
    const precision = 'precision highp int;\nprecision highp sampler2D;\n';
    output.material.vertexShader = precision + output.material.vertexShader;
    output.material.fragmentShader = precision + output.material.fragmentShader;
  }
  const second = output || quality.ao ? first.clone() : null;

  let dof = null;
  if (quality.dof) { // 景深要读取场景深度，必须紧跟在场景渲染之后
    dof = new DofPass(DofShader);
    if (quality.dofTaps) dof.material.defines.DOF_TAPS = quality.dofTaps;
    dof.uniforms.uNear.value = camera.near;
    dof.uniforms.uFar.value = camera.far;
    dof.uniforms.uFocus.value = DOF.focus;
    dof.uniforms.uRange.value = DOF.range;
  }
  let gtao = null;
  if (quality.ao) {
    gtao = new SolidOnlyGTAOPass(scene, camera, size.x, size.y);
    gtao.updateGtaoMaterial({ radius: AO.radius, thickness: AO.thickness });
    gtao.blendIntensity = AO.intensity;
  }
  const sanitize = new ShaderPass(SanitizeShader);
  const bloom = quality.bloom ? new UnrealBloomPass(size, BLOOM.strength, BLOOM.radius, BLOOM.threshold) : null;
  const grade = new ShaderPass(GradeShader);
  dust?.attach(grade.material);
  if (!output) grade.material.defines.COMBINE_OUTPUT = '';
  grade.renderToScreen = true;
  grade.uniforms.uLens.value = quality.lens;
  grade.uniforms.uSaturation.value = GRADE.saturation;
  grade.uniforms.uContrast.value = GRADE.contrast;
  grade.uniforms.uShadowTint.value.set(GRADE.shadowTint);
  grade.uniforms.uHighlightTint.value.set(GRADE.highlightTint);
  grade.uniforms.uTintAmount.value = GRADE.tintAmount;
  grade.uniforms.uVignette.value = GRADE.vignette;

  let blur = DOF.blur; // 当前的最大模糊半径（试验画面里会加大）
  const sync = () => {
    // 直接使用绘制缓冲的整数尺寸，初次绘制和窗口缩放时都只计算一次像素比。
    const { x, y } = renderer.getDrawingBufferSize(size);
    sceneTarget.setSize(x, y);
    first.setSize(x, y);
    second?.setSize(x, y);
    bloom?.setSize(x, y);
    gtao?.setSize(x, y);
    grade.uniforms.uGrainSize.value = Math.max(1, renderer.getPixelRatio() * 0.75);
    if (!dof) return;
    dof.uniforms.uResolution.value.copy(size);
    dof.uniforms.uMaxBlur.value = blur * renderer.getPixelRatio();
  };
  sync();

  const { lerp } = THREE.MathUtils;
  let look = 0; // 上一帧的电影感程度
  let focus = CINE.dofFocus[1]; // 试验画面里平滑后的对焦距离
  let grainTime = 0; // 颗粒图案的计时

  return {
    sceneTarget, dof, bloom,
    async prepare() {
      await preparePostMaterials(renderer, camera, sceneTarget, { dof, ao: gtao, bloom, sanitize, grade });
      if (!output) return;
      // OutputPass 到首次绘制才确定色彩空间和色调映射。先在尚未展示的中间缓冲上完成这一步。
      const previous = renderer.getRenderTarget();
      try { output.render(renderer, first, sceneTarget); }
      finally { renderer.setRenderTarget(previous); }
    },
    render() {
      const previous = renderer.getRenderTarget();
      renderer.setRenderTarget(sceneTarget);
      renderer.render(scene, camera);
      let input = sceneTarget;
      const apply = (pass) => {
        const destination = input === first ? second : first;
        pass.render(renderer, destination, input);
        input = destination;
      };
      if (dof?.enabled) apply(dof);
      if (gtao) apply(gtao);
      if (bloom?.enabled) {
        // 景深已在写入时清理颜色。没有景深或中间又叠了环境遮蔽才需要单独处理。
        if (!dof?.enabled || gtao) apply(sanitize);
        bloom.render(renderer, null, input);
      }
      if (output) apply(output);
      grade.render(renderer, null, input);
      renderer.setRenderTarget(previous);
    },
    setSize: sync,
    /**
     * 试验画面（core/look.js）：按电影感程度 k（0~1）调整景深、调色、色散和颗粒；k 一直为 0 时什么都不做
     * @param focusDist 景深对准多远的地方
     * @param still 为 true 时颗粒不闪动（减少动态效果）
     */
    update(dt, k, focusDist, still) {
      if (k === 0 && look === 0) return;
      look = k;
      const g = grade.uniforms;
      g.uSaturation.value = lerp(GRADE.saturation, CINE.saturation, k);
      g.uContrast.value = lerp(GRADE.contrast, CINE.contrast, k);
      g.uVignette.value = lerp(GRADE.vignette, CINE.vignette, k);
      g.uChroma.value = CINE.chroma * k;
      g.uGrain.value = CINE.grain * k;
      if (!still) g.uSeed.value = (Math.floor((grainTime += dt) * 24) % 64) * 1.37;
      if (!dof) return;
      focus += (focusDist - focus) * Math.min(1, dt * 2.5);
      dof.uniforms.uFocus.value = lerp(DOF.focus, focus, k);
      dof.uniforms.uRange.value = lerp(DOF.range, (CINE.dofRange * focus) / 12, k);
      dof.uniforms.uJitter.value = k;
      blur = lerp(DOF.blur, CINE.dofBlur, k);
      dof.uniforms.uMaxBlur.value = blur * renderer.getPixelRatio();
    },
  };
}
