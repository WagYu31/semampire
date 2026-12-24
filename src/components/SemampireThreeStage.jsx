import { useEffect, useRef } from 'react';
import * as THREE from 'three';

function createBokehTexture() {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
  grad.addColorStop(0.28, 'rgba(254, 91, 12, 0.72)');
  grad.addColorStop(0.65, 'rgba(254, 91, 12, 0.14)');
  grad.addColorStop(1, 'rgba(254, 91, 12, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

function createPrecisionOrbit(radius, segments = 128) {
  const pts = [];
  for (let i = 0; i < segments; i += 1) {
    const theta = (i / segments) * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(theta) * radius, Math.sin(theta) * radius, 0));
  }
  return new THREE.BufferGeometry().setFromPoints(pts);
}

/**
 * Refined Three.js WebGL 3D Depth Stage for Semampire:
 * Flowing 3D espresso-aroma particle ribbon field, ultra-fine orbital hairlines,
 * and soft flame-orange depth bokeh — reacting smoothly to pointer & scroll.
 */
export function SemampireThreeStage() {
  const containerRef = useRef(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      return undefined;
    }

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || 680;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.setClearColor(0x000000, 0);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, width / Math.max(height, 1), 0.1, 100);
    camera.position.set(0, 0.3, 12.5);

    const rootGroup = new THREE.Group();
    scene.add(rootGroup);

    const bokehTex = createBokehTexture();

    // 1. Flowing 3D topographic aroma wave grid (sleek dark-mode editorial depth)
    const cols = 42;
    const rows = 18;
    const waveCount = cols * rows;
    const wavePositions = new Float32Array(waveCount * 3);
    const waveColors = new Float32Array(waveCount * 3);
    const baseCoords = new Float32Array(waveCount * 2);

    const orangeCol = new THREE.Color(0xfe5b0c);
    const warmWhite = new THREE.Color(0xffb085);
    const dimCoal = new THREE.Color(0x4a2414);

    let ptr = 0;
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        const u = (c / (cols - 1) - 0.5) * 20;
        const v = (r / (rows - 1) - 0.5) * 9;
        baseCoords[ptr * 2] = u;
        baseCoords[ptr * 2 + 1] = v;

        wavePositions[ptr * 3] = u;
        wavePositions[ptr * 3 + 1] = -2.4 + v * 0.28;
        wavePositions[ptr * 3 + 2] = -3.8 - r * 0.24;

        const distGlow = Math.max(0, 1 - Math.hypot(u * 0.11, v * 0.22));
        const mixed = dimCoal
          .clone()
          .lerp(orangeCol, Math.min(1, distGlow * 1.15))
          .lerp(warmWhite, Math.pow(distGlow, 3) * 0.55);

        waveColors[ptr * 3] = mixed.r;
        waveColors[ptr * 3 + 1] = mixed.g;
        waveColors[ptr * 3 + 2] = mixed.b;
        ptr += 1;
      }
    }

    const waveGeo = new THREE.BufferGeometry();
    waveGeo.setAttribute('position', new THREE.BufferAttribute(wavePositions, 3));
    waveGeo.setAttribute('color', new THREE.BufferAttribute(waveColors, 3));

    const waveMat = new THREE.PointsMaterial({
      size: 0.14,
      map: bokehTex || undefined,
      vertexColors: true,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const waveMesh = new THREE.Points(waveGeo, waveMat);
    waveMesh.rotation.x = -0.34;
    rootGroup.add(waveMesh);

    // 2. Precision hair-thin orbital rings (clean architectural depth, no bulky blobs)
    const orbitGeoA = createPrecisionOrbit(4.9, 140);
    const orbitMatA = new THREE.LineBasicMaterial({
      color: 0xfe5b0c,
      transparent: true,
      opacity: 0.26,
    });
    const orbitA = new THREE.LineLoop(orbitGeoA, orbitMatA);
    orbitA.position.set(2.9, 0.1, -3.2);
    orbitA.rotation.set(1.18, 0.34, 0.25);
    rootGroup.add(orbitA);

    const orbitGeoB = createPrecisionOrbit(6.6, 140);
    const orbitMatB = new THREE.LineBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.08,
    });
    const orbitB = new THREE.LineLoop(orbitGeoB, orbitMatB);
    orbitB.position.set(2.5, -0.2, -4.4);
    orbitB.rotation.set(0.84, -0.45, 0.5);
    rootGroup.add(orbitB);

    // 3. Soft floating ambient flame-ember dust particles at staggered Z-depth
    const dustCount = 95;
    const dustPos = new Float32Array(dustCount * 3);
    const dustBaseY = new Float32Array(dustCount);
    for (let i = 0; i < dustCount; i += 1) {
      dustPos[i * 3] = (Math.random() - 0.5) * 18;
      const y = (Math.random() - 0.5) * 9.5;
      dustPos[i * 3 + 1] = y;
      dustBaseY[i] = y;
      dustPos[i * 3 + 2] = (Math.random() - 0.5) * 7 - 2.4;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
    const dustMat = new THREE.PointsMaterial({
      size: 0.2,
      map: bokehTex || undefined,
      color: 0xfe5b0c,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const dust = new THREE.Points(dustGeo, dustMat);
    rootGroup.add(dust);

    let targetMouseX = 0;
    let targetMouseY = 0;
    let curMouseX = 0;
    let curMouseY = 0;
    let scrollFactor = 0;
    let inView = true;

    const onPointerMove = (e) => {
      targetMouseX = (e.clientX / Math.max(window.innerWidth, 1) - 0.5) * 2;
      targetMouseY = (e.clientY / Math.max(window.innerHeight, 1) - 0.5) * 2;
    };

    const onScroll = () => {
      scrollFactor = Math.min(1.5, window.scrollY / Math.max(window.innerHeight, 1));
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const nw = Math.max(entry.contentRect.width, 1);
      const nh = Math.max(entry.contentRect.height, 1);
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
    });
    resizeObserver.observe(container);

    const visibilityObserver = new IntersectionObserver(
      (entries) => {
        inView = entries[0]?.isIntersecting ?? true;
      },
      { threshold: 0.02 }
    );
    visibilityObserver.observe(container);

    let rafId = 0;
    const clock = new THREE.Clock();

    const renderFrame = (t) => {
      curMouseX += (targetMouseX - curMouseX) * 0.05;
      curMouseY += (targetMouseY - curMouseY) * 0.05;

      // Animate smooth aroma wave surface
      const posAttr = waveGeo.attributes.position;
      const arr = posAttr.array;
      for (let i = 0; i < waveCount; i += 1) {
        const u = baseCoords[i * 2];
        const v = baseCoords[i * 2 + 1];
        const ripple =
          Math.sin(u * 0.36 + t * 0.72) * 0.42 +
          Math.cos(v * 0.55 - t * 0.55) * 0.28 +
          Math.sin((u + v) * 0.24 + t * 0.4) * 0.22;
        arr[i * 3 + 1] = -2.35 + v * 0.26 + ripple;
      }
      posAttr.needsUpdate = true;

      // Gentle upward ember drift
      const dAttr = dustGeo.attributes.position;
      const dArr = dAttr.array;
      for (let i = 0; i < dustCount; i += 1) {
        dArr[i * 3 + 1] = dustBaseY[i] + Math.sin(t * 0.5 + i * 0.7) * 0.22;
      }
      dAttr.needsUpdate = true;

      rootGroup.rotation.y = curMouseX * 0.16 + scrollFactor * 0.32;
      rootGroup.rotation.x = -curMouseY * 0.09 + scrollFactor * 0.14;
      camera.position.z = 12.5 - scrollFactor * 1.4;
      camera.position.y = 0.3 - scrollFactor * 0.65;

      orbitA.rotation.z = 0.25 + t * 0.06 + scrollFactor * 0.55;
      orbitB.rotation.z = 0.5 - t * 0.04 - scrollFactor * 0.35;
      dust.rotation.y = t * 0.025;

      renderer.render(scene, camera);
    };

    if (prefersReduced) {
      renderFrame(0);
    } else {
      const tick = () => {
        rafId = window.requestAnimationFrame(tick);
        if (!inView) return;
        renderFrame(clock.getElapsedTime());
      };
      rafId = window.requestAnimationFrame(tick);
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('scroll', onScroll);
      resizeObserver.disconnect();
      visibilityObserver.disconnect();
      waveGeo.dispose();
      waveMat.dispose();
      orbitGeoA.dispose();
      orbitMatA.dispose();
      orbitGeoB.dispose();
      orbitMatB.dispose();
      dustGeo.dispose();
      dustMat.dispose();
      bokehTex?.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return <div ref={containerRef} className="sm-three-stage" aria-hidden="true" />;
}
