/**
 * Subtle Three.js floating champagne gold motes & faceted crystal/emerald accents
 * for the luminous Cartier/Tanishq-inspired Hero Banner.
 */
(function initHeroParticles() {
  const canvas = document.getElementById('heroParticlesCanvas');
  if (!canvas || typeof THREE === 'undefined') return;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
  } catch (err) {
    return;
  }

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, canvas.clientWidth / (canvas.clientHeight || 1), 0.1, 100);
  camera.position.z = 12;

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);

  const ambient = new THREE.AmbientLight(0xfff9eb, 1.1);
  scene.add(ambient);
  const keyLight = new THREE.PointLight(0xc59b43, 2.0, 40);
  keyLight.position.set(5, 6, 8);
  scene.add(keyLight);

  // Floating champagne gold motes
  const moteCount = 65;
  const positions = new Float32Array(moteCount * 3);
  const speeds = [];
  for (let i = 0; i < moteCount; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 18;
    positions[i * 3 + 1] = (Math.random() - 0.5) * 10;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 6;
    speeds.push(0.0018 + Math.random() * 0.0035);
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const moteMat = new THREE.PointsMaterial({
    color: 0xc59b43,
    size: 0.085,
    transparent: true,
    opacity: 0.45,
  });
  const motes = new THREE.Points(moteGeo, moteMat);
  scene.add(motes);

  // 6 Faceted Gold & Diamond Crystal Accents
  const gemGeo = new THREE.OctahedronGeometry(0.2, 0);
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xc59b43,
    metalness: 0.85,
    roughness: 0.2,
    transparent: true,
    opacity: 0.42,
  });
  const diamondMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    metalness: 0.25,
    roughness: 0.08,
    transparent: true,
    opacity: 0.5,
  });

  const gems = [];
  for (let i = 0; i < 6; i++) {
    const mesh = new THREE.Mesh(gemGeo, i % 2 === 0 ? goldMat : diamondMat);
    mesh.position.set((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 7, -1 - Math.random() * 3);
    const s = 0.55 + Math.random() * 0.7;
    mesh.scale.set(s, s * 1.25, s);
    gems.push({
      mesh,
      baseY: mesh.position.y,
      phase: Math.random() * Math.PI * 2,
      rotSpeed: 0.0035 + Math.random() * 0.005,
    });
    scene.add(mesh);
  }

  let isVisible = true;

  const resize = () => {
    const parent = canvas.parentElement;
    if (!parent) return;
    const w = parent.clientWidth || window.innerWidth;
    const h = parent.clientHeight || 560;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  };

  window.addEventListener('resize', resize);
  resize();

  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(
      (entries) => {
        isVisible = entries[0]?.isIntersecting ?? true;
      },
      { threshold: 0.05 }
    );
    observer.observe(canvas);
  }

  let t = 0;
  function animate() {
    requestAnimationFrame(animate);
    if (!isVisible || document.hidden) return;
    t += 0.011;

    const posAttr = moteGeo.getAttribute('position');
    for (let i = 0; i < moteCount; i++) {
      let y = posAttr.getY(i) + speeds[i];
      if (y > 5.2) y = -5.2;
      posAttr.setY(i, y);
    }
    posAttr.needsUpdate = true;
    motes.rotation.y = Math.sin(t * 0.25) * 0.06;

    for (const g of gems) {
      g.mesh.rotation.y += g.rotSpeed;
      g.mesh.rotation.x += g.rotSpeed * 0.6;
      g.mesh.position.y = g.baseY + Math.sin(t + g.phase) * 0.28;
    }

    renderer.render(scene, camera);
  }

  animate();
})();
