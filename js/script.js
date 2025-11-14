import * as THREE from 'three';
import { VRButton } from 'three/addons/webxr/VRButton.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';

/** ====== CONFIG ====== */
const FBX_MODEL_PATH = 'models/Aula.fbx'; // <-- tu modelo FBX
const TARGET_HEIGHT_METERS = 3.0;         // altura total del modelo ya escalado
const INSIDE_VIEW = true;                 // true = empieza dentro del modelo

/** ====== Escena base ====== */
let scene, camera, renderer, controls;
const app = document.getElementById('app');
let xrRig;      // grupo que contiene la cámara para VR
let modelRoot;  // referencia al FBX
let headLamp;   // linterna

init();
loadFBX(FBX_MODEL_PATH);
animate();

function init() {
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0d1117);

  // Cámara
  camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.01, 4000);

  // RIG XR: mover este grupo = mover al usuario
  xrRig = new THREE.Group();
  // MUY IMPORTANTE: la cámara está en el origen del rig
  camera.position.set(0, 0, 0);
  xrRig.add(camera);
  scene.add(xrRig);

  // Render
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType('local-floor');
  app.appendChild(renderer.domElement);
  document.body.appendChild(VRButton.createButton(renderer));

  // Luces generales
  scene.add(new THREE.HemisphereLight(0xffffff, 0x222233, 0.8));
  const dir = new THREE.DirectionalLight(0xffffff, 1.1);
  dir.position.set(4, 6, 3);
  scene.add(dir);

  // Linterna en la cabeza (para interiores)
  headLamp = new THREE.PointLight(0xffffff, 1.5, 8, 2.0);
  camera.add(headLamp);

  // Piso de referencia SOLO si miras desde fuera
  if (!INSIDE_VIEW) {
    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(10, 64),
      new THREE.MeshStandardMaterial({ color: 0x0b1320, metalness: 0, roughness: 1 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = 0;
    scene.add(ground);
  }

  // Controles PC: primera persona 360° sobre tu eje
  controls = new PointerLockControls(camera, renderer.domElement);

  // Clic para activar/desactivar el control del mouse
  document.addEventListener('click', () => {
    if (!renderer.xr.isPresenting) {
      if (!controls.isLocked) controls.lock();
    }
  });

  window.addEventListener('resize', onResize);
}

function loadFBX(url) {
  const loader = new FBXLoader();
  loader.load(
    url,
    (obj) => {
      modelRoot = obj;

      // Materiales
      modelRoot.traverse((c) => {
        if (c.isMesh) {
          c.material.side = INSIDE_VIEW ? THREE.DoubleSide : THREE.FrontSide;
          c.castShadow = false;
          c.receiveShadow = false;
        }
      });

      autoFitAndCenter(modelRoot);
      scene.add(modelRoot);
    },
    undefined,
    (err) => console.error('FBX error:', err)
  );
}

/**
 * Centra el modelo, lo escala y coloca el "usuario" dentro o fuera.
 */
function autoFitAndCenter(root) {
  // 1) Bounding box original
  const bbox = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  bbox.getSize(size);
  bbox.getCenter(center);

  const originalHeight = Math.max(size.y, 1e-6);

  // 2) Escala uniforme
  const scale = TARGET_HEIGHT_METERS / originalHeight;
  root.scale.setScalar(scale);

  // 3) Bounding box ya escalado
  const bboxScaled = new THREE.Box3().setFromObject(root);
  const sizeScaled = new THREE.Vector3();
  const centerScaled = new THREE.Vector3();
  bboxScaled.getSize(sizeScaled);
  bboxScaled.getCenter(centerScaled);

  // 4) Centrar modelo: base en y = 0, centro en x/z = 0
  const yMin = bboxScaled.min.y;
  root.position.x = -centerScaled.x;
  root.position.z = -centerScaled.z;
  root.position.y = -yMin;

  // 5) Bounding box FINAL (después de centrar)
  const bboxFinal = new THREE.Box3().setFromObject(root);
  const sizeFinal = new THREE.Vector3();
  const centerFinal = new THREE.Vector3();
  bboxFinal.getSize(sizeFinal);
  bboxFinal.getCenter(centerFinal);

  if (INSIDE_VIEW) {
    // Piso y dimensiones finales
    const floorY = bboxFinal.min.y;      // suele ser 0
    const totalHeight = sizeFinal.y;
    const totalDepth = bboxFinal.max.z - bboxFinal.min.z;

    // Altura "humana": 1.7 m sobre el piso o máx 80% de la altura del aula
    const eyeY = Math.min(floorY + 1.7, floorY + totalHeight * 0.8);

    // Centro en X/Z del aula
    const centerX = centerFinal.x;  // tras centrar debería ser ~0
    const centerZ = centerFinal.z;  // tras centrar debería ser ~0

    // Nos colocamos dentro del salón, algo hacia una pared (ajustaste -0.5)
    const eyeZ = centerZ + totalDepth * -0.1;

    // Usuario dentro del modelo (posición del rig = posición de los ojos)
    xrRig.position.set(centerX, eyeY, eyeZ);

    // Orientación inicial: mirar al centro del aula
    const lookAtWorld = new THREE.Vector3(centerX, eyeY, centerZ);
    camera.lookAt(lookAtWorld);
  } else {
    // Vista externa encuadrando el modelo
    const sphere = new THREE.Sphere();
    bboxFinal.getBoundingSphere(sphere);
    const halfFov = THREE.MathUtils.degToRad(camera.fov / 2);
    const dist = sphere.radius / Math.sin(halfFov);

    camera.position.set(
      sphere.center.x + sphere.radius * 0.3,
      sphere.center.y + sphere.radius * 0.3,
      dist * 1.2
    );
    camera.lookAt(sphere.center);
  }
}

function onResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}

function animate() {
  renderer.setAnimationLoop(() => {
    // PointerLockControls no necesita update() si no mueves posición
    renderer.render(scene, camera);
  });
}