// ======= Firebase и TonConnect настройки =======
const firebaseConfig = {
  apiKey: "AIzaSyA2mxa0BR-V7FtqCFxkXtSoOTGUFXbI4M4",
  authDomain: "gammaton-fdbfd.firebaseapp.com",
  databaseURL: "https://gammaton-fdbfd-default-rtdb.firebaseio.com",
  projectId: "gammaton-fdbfd",
  storageBucket: "gammaton-fdbfd.appspot.com",
  messagingSenderId: "118045498245",
  appId: "1:118045498245:web:f09ac245c00b2040c1c2ec"
};
firebase.initializeApp(firebaseConfig);
const db = firebase.database();

// TonConnect SDK (TON кошелёк для оплаты)
const tonWalletAddress = "UQAmTM_EE8D6seecLKf-h8aXVQasliniDDQ52EvBj7PqExNr";
let tonConnect;
try {
  tonConnect = new TonConnectSDK.TonConnect();
} catch (e) {
  console.warn('TonConnect SDK не подключен');
}

// ======= Статика игры =======
const buildings = [
  {
    id: 'solar',
    name: 'Солнечная батарея',
    baseCost: 7,
    levels: [7, 10, 37, 54, 107],
    earn: [700, 1000, 2100, 4400, 5700],
    img: 'solar.png'
  },
  {
    id: 'wind',
    name: 'Воздушная батарея',
    baseCost: 21,
    levels: [21, 58, 127, 256, 448],
    earn: [2100, 4400, 5700, 9600, 17300],
    img: 'wind.png'
  },
  {
    id: 'water',
    name: 'Водная батарея',
    baseCost: 76,
    levels: [76, 148, 272, 437, 821],
    earn: [5700, 9600, 17300, 26700, 48400],
    img: 'water.png'
  },
  {
    id: 'premium',
    name: 'Премиум батарея',
    baseCost: 999,
    levels: [999, 1500, 2900, 4100, 6000],
    earn: [15000, 24000, 31000, 42000, 58000],
    img: 'premium.png',
    premium: true
  }
];
const exchangeRates = {
  tonToGamma: 10000, // 1 TON = 10000 gamma
  gammaToTon: 10000000, // 10M gamma = 5 TON
  energyToGamma: 10000, // 10k energy = 10 gamma
  premiumMonth: 5, // TON
  premiumForever: 30 // TON
};

// ======= Состояние пользователя =======
let user = {
  id: null,
  name: '',
  energy: 0,
  gamma: 0,
  ton: 0,
  premium: false,
  premiumForever: false,
  premiumUntil: null,
  buildings: {}, // { solar: 1, wind: 0, ... }
  lastEnergySpin: 0,
  lastLuckSpin: 0,
  joinDate: null,
  withdrawRequests: []
};

// ======= Firebase Аутентификация =======
firebase.auth().onAuthStateChanged(async (u) => {
  if (u) {
    user.id = u.uid;
    user.name = u.displayName || ('Игрок_' + u.uid.substring(0, 6));
    await loadUserState();
    updateUI();
    startEarningTimer();
    updateLeaderboard();
  } else {
    firebase.auth().signInAnonymously();
  }
});

// ======= Загрузка и сохранение =======
async function loadUserState() {
  const snap = await db.ref('users/' + user.id).once('value');
  if (snap.exists()) {
    Object.assign(user, snap.val());
    if (!user.buildings) user.buildings = {};
    if (!user.joinDate) user.joinDate = Date.now();
    if (!user.withdrawRequests) user.withdrawRequests = [];
  } else {
    user.energy = 0; user.gamma = 0; user.ton = 0;
    user.premium = false; user.premiumForever = false; user.premiumUntil = null;
    user.buildings = {};
    user.lastEnergySpin = 0; user.lastLuckSpin = 0;
    user.joinDate = Date.now();
    user.withdrawRequests = [];
    await saveUserState();
  }
}
async function saveUserState() {
  await db.ref('users/' + user.id).set(user);
}

// ======= UI обновление =======
function updateUI() {
  document.getElementById('energy-balance').textContent = Math.floor(user.energy);
  document.getElementById('gamma-balance').textContent = Math.floor(user.gamma);
  document.getElementById('ton-balance').textContent = user.ton.toFixed(2);
  let premiumText = '';
  if (user.premiumForever) premiumText = '<span class="premium-badge">Премиум ∞</span>';
  else if (user.premium && user.premiumUntil) {
    let d = new Date(user.premiumUntil); premiumText = `<span class="premium-badge">Премиум до ${d.toLocaleDateString()}</span>`;
  } else premiumText = '';
  document.getElementById('premium-status').innerHTML = premiumText;
  updateCityTab();
  updateStoreTab();
  updateExchangeTab();
}
function updateCityTab() {
  let html = '';
  let earn = 0;
  for (const b of buildings) {
    if (b.premium && !(user.premium || user.premiumForever)) continue;
    const lvl = user.buildings[b.id] || 0;
    if (lvl === 0) continue;
    html += `<div class="store-item">
      <img class="store-img" src="${b.img}" alt="${b.name}">
      <div>
        <div>${b.name} <span style="color:#888;">LVL ${lvl}</span></div>
        <div style="font-size:0.97em;">${b.earn[lvl-1]} э/ч</div>
      </div>
      <div>
        ${lvl < 5 ? `<button class="btn-upgrade" onclick="upgradeBuilding('${b.id}')">Улучшить (${b.levels[lvl] || 'max'} γ)</button>` : ''}
      </div>
    </div>`;
    earn += b.earn[lvl-1] || 0;
  }
  document.getElementById('city-buildings').innerHTML = html || "<div style='color:#aaa;'>Нет зданий. Купите в магазине!</div>";
  document.getElementById('city-earn-hint').textContent = earn ? `Ваш доход энергии: ${earn} э/час` : '';
}
function updateStoreTab() {
  let html = '';
  for (const b of buildings) {
    if (b.premium && !(user.premium || user.premiumForever)) continue;
    const lvl = user.buildings[b.id] || 0;
    html += `<div class="store-item">
      <img class="store-img" src="${b.img}" alt="${b.name}">
      <div>
        <div>${b.name} ${b.premium ? '<span class="premium-badge">Премиум</span>' : ''}</div>
        <div style="font-size:0.97em;">${lvl ? `LVL ${lvl} (${b.earn[lvl-1]} э/ч)` : `Доход: ${b.earn[0]} э/ч`}</div>
      </div>
      <div>
        ${lvl === 0 ? `<button class="btn-buy" onclick="buyBuilding('${b.id}')">Купить (${b.baseCost} γ)</button>` : ''}
        ${lvl > 0 && lvl < 5 ? `<button class="btn-upgrade" onclick="upgradeBuilding('${b.id}')">Улучшить (${b.levels[lvl]} γ)</button>` : ''}
        ${lvl === 5 ? '<span style="color:#aaa;">Максимум</span>' : ''}
      </div>
    </div>`;
  }
  document.getElementById('store-list').innerHTML = html;
}
function updateExchangeTab() {
  let html = `
    <div class="exchange-item">
      <span>1 TON = ${exchangeRates.tonToGamma} γ</span>
      <button class="btn-exchange" onclick="exchangeTonToGamma()">Обменять</button>
    </div>
    <div class="exchange-item">
      <span>10M γ = 5 TON</span>
      <button class="btn-exchange" onclick="exchangeGammaToTon()">Обменять</button>
    </div>
    <div class="exchange-item">
      <span>10k энергии = 10 γ</span>
      <button class="btn-exchange" onclick="exchangeEnergyToGamma()">Обменять</button>
    </div>
  `;
  document.getElementById('exchange-list').innerHTML = html;
}

// ======= Таймер добычи энергии =======
function startEarningTimer() {
  setInterval(() => {
    let earn = 0;
    for (const b of buildings) {
      const lvl = user.buildings[b.id] || 0;
      if (lvl > 0 && (!b.premium || user.premium || user.premiumForever)) {
        earn += b.earn[lvl-1] || 0;
      }
    }
    user.energy += earn / 3600; // в час, обновляем каждую сек
    document.getElementById('energy-balance').textContent = Math.floor(user.energy);
    if (earn > 0) document.getElementById('city-earn-hint').textContent = `Ваш доход энергии: ${earn} э/час`;
    saveUserState();
  }, 1000);
}

// ======= Покупка и улучшение зданий =======
async function buyBuilding(id) {
  const b = buildings.find(x=>x.id===id);
  if (!b) return;
  if (user.gamma < b.baseCost) return alert('Недостаточно Gamma Coin!');
  user.buildings[id] = 1;
  user.gamma -= b.baseCost;
  await saveUserState();
  updateUI();
}
async function upgradeBuilding(id) {
  const b = buildings.find(x=>x.id===id);
  if (!b) return;
  const lvl = user.buildings[id] || 0;
  if (lvl >= 5) return alert('Максимальный уровень!');
  const cost = b.levels[lvl];
  if (user.gamma < cost) return alert('Недостаточно Gamma Coin!');
  user.buildings[id] = lvl + 1;
  user.gamma -= cost;
  await saveUserState();
  updateUI();
}

// ======= Обмен валют =======
async function exchangeTonToGamma() {
  if (user.ton < 1) return alert('Недостаточно TON!');
  user.ton -= 1;
  user.gamma += exchangeRates.tonToGamma;
  await saveUserState();
  updateUI();
}
async function exchangeGammaToTon() {
  if (user.gamma < exchangeRates.gammaToTon) return alert('Недостаточно Gamma Coin!');
  user.gamma -= exchangeRates.gammaToTon;
  user.ton += 5;
  await saveUserState();
  updateUI();
}
async function exchangeEnergyToGamma() {
  if (user.energy < exchangeRates.energyToGamma) return alert('Недостаточно энергии!');
  user.energy -= exchangeRates.energyToGamma;
  user.gamma += 10;
  await saveUserState();
  updateUI();
}

// ======= Навигация =======
const tabs = ['city', 'store', 'events', 'leaderboard', 'exchange'];
tabs.forEach(tab => {
  document.getElementById('nav-' + tab).onclick = () => showTab(tab);
});
function showTab(tab) {
  tabs.forEach(t => {
    document.getElementById('tab-' + t).classList.remove('active');
    document.getElementById('nav-' + t).classList.remove('active');
  });
  document.getElementById('tab-' + tab).classList.add('active');
  document.getElementById('nav-' + tab).classList.add('active');
}

// ======= Рулетка энергии =======
document.getElementById('btn-energy').onclick = () => openModal('modal-energy');
document.getElementById('btn-spin-energy').onclick = async () => {
  if (Date.now() - (user.lastEnergySpin||0) < 24*3600*1000) {
    document.getElementById('energy-roulette-result').textContent = 'Крутить можно 1 раз в сутки!';
    return;
  }
  let reward = Math.floor(100 + Math.random() * 1900);
  user.energy += reward;
  user.lastEnergySpin = Date.now();
  await saveUserState();
  document.getElementById('energy-roulette-result').textContent = `Вам выпало: ${reward} ⚡ энергии!`;
  updateUI();
};
// ======= Рулетка удачи =======
document.getElementById('btn-luck').onclick = () => openModal('modal-luck');
document.getElementById('btn-spin-luck').onclick = async () => {
  if (user.ton < 1) {
    document.getElementById('luck-roulette-result').textContent = 'Недостаточно TON!';
    return;
  }
  if (Date.now() - (user.lastLuckSpin||0) < 3600 * 1000) {
    document.getElementById('luck-roulette-result').textContent = 'Крутить можно раз в час!';
    return;
  }
  user.lastLuckSpin = Date.now();
  user.ton -= 1;
  let rnd = Math.random();
  let result;
  if (rnd <= 0.99) result = (0.5 + Math.random() * 0.5).toFixed(2);
  else result = (1 + Math.random() * 4).toFixed(2);
  user.ton += parseFloat(result);
  await saveUserState();
  document.getElementById('luck-roulette-result').textContent = `Вам выпало: ${result} TON!`;
  updateUI();
};

// ======= Премиум =======
document.getElementById('btn-premium').onclick = () => openModal('modal-premium');
document.getElementById('btn-pay-premium-month').onclick = async () => {
  if (user.ton < exchangeRates.premiumMonth) {
    alert('Недостаточно TON!');
    return;
  }
  user.ton -= exchangeRates.premiumMonth;
  user.premium = true;
  user.premiumUntil = Date.now() + 30*24*3600*1000;
  await saveUserState();
  updateUI();
  closeModal('modal-premium');
};
document.getElementById('btn-pay-premium-forever').onclick = async () => {
  if (user.ton < exchangeRates.premiumForever) {
    alert('Недостаточно TON!');
    return;
  }
  user.ton -= exchangeRates.premiumForever;
  user.premiumForever = true;
  user.premium = true;
  user.premiumUntil = null;
  await saveUserState();
  updateUI();
  closeModal('modal-premium');
};

// ======= Пополнение TON =======
document.getElementById('btn-deposit').onclick = () => openModal('modal-deposit');
document.getElementById('btn-confirm-deposit').onclick = async () => {
  let amount = parseInt(document.getElementById('deposit-amount').value);
  if (isNaN(amount) || amount < 1 || amount > 100) {
    document.getElementById('deposit-status').textContent = 'Сумма от 1 до 100 TON.';
    return;
  }
  document.getElementById('deposit-status').innerHTML = `Отправьте <b>${amount} TON</b> на адрес:<br><span style="word-break:break-all;">${tonWalletAddress}</span><br>После оплаты TON появится в течение минуты.`;
  // ТОН-коннект (открыть кошелёк)
  if (tonConnect) {
    tonConnect.sendTransaction({
      messages: [{
        address: tonWalletAddress,
        amount: (amount * 1e9).toString(), // NanoTon
      }],
      validUntil: Math.floor(Date.now()/1000) + 600,
    });
  }
  // Автопроверка платежа
  setTimeout(async () => {
    // Здесь можно добавить автоматическую проверку через TON API (нужен бэкенд)
    user.ton += amount;
    await saveUserState();
    updateUI();
    document.getElementById('deposit-status').textContent = 'Баланс пополнен!';
  }, 60000); // эмуляция 1 минута
};

// ======= Вывод TON =======
document.getElementById('btn-withdraw').onclick = () => openModal('modal-withdraw');
document.getElementById('btn-confirm-withdraw').onclick = async () => {
  let address = document.getElementById('withdraw-address').value.trim();
  let amount = parseFloat(document.getElementById('withdraw-amount').value);
  if (user.ton < amount || amount < 1 || amount > 100) {
    document.getElementById('withdraw-status').textContent = 'Недостаточно TON или неверная сумма.';
    return;
  }
  let days = Math.floor((Date.now() - user.joinDate)/86400000);
  if (days < 100) {
    document.getElementById('withdraw-status').textContent = `Вывод доступен через ${100-days} дней.`;
    return;
  }
  user.ton -= amount;
  user.withdrawRequests.push({address, amount, date: Date.now()});
  await saveUserState();
  document.getElementById('withdraw-status').textContent = 'Запрос отправлен. Ожидайте перевод!';
  updateUI();
};

// ======= Модальные окна =======
function openModal(id) { document.getElementById(id).classList.add('active'); }
function closeModal(id) { document.getElementById(id).classList.remove('active'); }

// ======= Онлайн лидерборд =======
async function updateLeaderboard() {
  const snap = await db.ref('users').orderByChild('energy').limitToLast(10).once('value');
  const arr = [];
  snap.forEach(child => {
    arr.push({name: child.val().name || ('Игрок_' + child.key.substr(0,6)), energy: child.val().energy||0, id: child.key});
  });
  arr.sort((a,b)=>b.energy-a.energy);
  let html = '';
  for (let i=0; i<arr.length; ++i) {
    html += `<div class="leaderboard-user${arr[i].id===user.id?' me':''}">
      <span>${i+1}. ${arr[i].name}</span>
      <span>${Math.floor(arr[i].energy)} ⚡</span>
    </div>`;
  }
  document.getElementById('leaderboard-list').innerHTML = html;
}

// ======= Картинки зданий =======
// Добавьте свои картинки зданий в репозиторий Github и укажите их имена в buildings.img:
// Например: 'solar.png', 'wind.png', 'water.png', 'premium.png'

// ======= Плавные переходы =======
// Все вкладки снабжены плавной анимацией через CSS переходы и keyframes

// ======= Вспомогательное =======
window.buyBuilding = buyBuilding;
window.upgradeBuilding = upgradeBuilding;
window.openModal = openModal;
window.closeModal = closeModal;
