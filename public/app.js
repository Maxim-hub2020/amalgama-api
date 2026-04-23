import * as THREE from 'https://unpkg.com/three@0.165.0/build/three.module.js';
import { OrbitControls } from 'https://unpkg.com/three@0.165.0/examples/jsm/controls/OrbitControls.js';

const canvas = document.getElementById('scene');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0d1a2f);

const camera = new THREE.PerspectiveCamera(65, 2, 0.1, 100);
camera.position.set(5, 3.5, 7);

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 1.2, 0);
controls.enableDamping = true;
controls.maxDistance = 16;
controls.minDistance = 3;

scene.add(new THREE.AmbientLight(0xffffff, 0.7));
const dirLight = new THREE.DirectionalLight(0xffffff, 1.1);
dirLight.position.set(5, 8, 3);
scene.add(dirLight);

const room = new THREE.Mesh(
  new THREE.BoxGeometry(12, 6, 12),
  new THREE.MeshStandardMaterial({ color: 0x1f355a, side: THREE.BackSide })
);
room.position.y = 3;
scene.add(room);

const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(12, 12),
  new THREE.MeshStandardMaterial({ color: 0xbca983, roughness: 0.85 })
);
floor.rotation.x = -Math.PI / 2;
scene.add(floor);

const items = [
  {
    title: 'Шкаф-купе',
    description: 'Точный раскрой и фурнитура BLUM. Варианты наполнения под ваш сценарий.',
    price: 'от 35 000 ₽',
    mesh: new THREE.Mesh(new THREE.BoxGeometry(2.8, 2.8, 0.8), new THREE.MeshStandardMaterial({ color: 0x6f5c45 })),
    position: [-3.8, 1.4, -4.8]
  },
  {
    title: 'Зеркальная панель',
    description: 'Осветление, антизапотевание и сенсорная подсветка по периметру.',
    price: 'от 9 900 ₽',
    mesh: new THREE.Mesh(new THREE.PlaneGeometry(2, 1.6), new THREE.MeshStandardMaterial({ color: 0xc7d8ee, metalness: 0.9, roughness: 0.1 })),
    position: [4.7, 1.7, -3.8]
  },
  {
    title: 'Душевая перегородка',
    description: 'Закалённое стекло 10 мм, покрытия easy-clean, аккуратные стыки.',
    price: 'от 28 000 ₽',
    mesh: new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.5, 0.06), new THREE.MeshPhysicalMaterial({ color: 0xb6ddff, transparent: true, opacity: 0.35 })),
    position: [4.8, 1.3, 1.4]
  }
];

const hotspotRoot = document.getElementById('hotspots');
items.forEach((item) => {
  item.mesh.position.set(...item.position);
  scene.add(item.mesh);

  const card = document.createElement('article');
  card.innerHTML = `<h4>${item.title}</h4><p>${item.description}</p><strong>${item.price}</strong>`;
  hotspotRoot.appendChild(card);
});

function resizeRenderer() {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (canvas.width !== width || canvas.height !== height) {
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }
}

function animate() {
  resizeRenderer();
  controls.update();
  renderer.render(scene, camera);
  requestAnimationFrame(animate);
}
animate();

const form = document.getElementById('request-form');
const message = document.getElementById('form-message');

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const data = Object.fromEntries(new FormData(form).entries());
  const text = `Новая заявка с лендинга:%0AИмя: ${data.name}%0AТелефон: ${data.phone}%0AУслуга: ${data.service}`;
  window.open(`https://wa.me/79990000000?text=${text}`, '_blank');
  message.textContent = 'Спасибо! Мы открыли WhatsApp для отправки заявки.';
  form.reset();
});
