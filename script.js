(() => {
  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  const W = 1180;
  const HOSPITAL_W = 960;
  const H = 600;

  // --- Audio (Web Audio API, no external files) ---
  let audioCtx = null;
  let muted = false;
  let masterVolume = 0.7;

  function playTone(freq, duration = 0.12, type = "sine", volume = 0.12) {
    if (muted || masterVolume <= 0) return;
    try {
      if (!audioCtx) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      }
      if (audioCtx.state === "suspended") audioCtx.resume();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
      gain.gain.setValueAtTime(volume * masterVolume, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + duration);
    } catch {
      // Ignore audio errors if blocked
    }
  }

  function sfxPickup() {
    playTone(520, 0.08, "triangle", 0.12);
    setTimeout(() => playTone(740, 0.1, "triangle", 0.12), 55);
  }

  function sfxCure() {
    playTone(523.25, 0.1, "sine", 0.13);
    setTimeout(() => playTone(659.25, 0.1, "sine", 0.13), 80);
    setTimeout(() => playTone(783.99, 0.18, "sine", 0.14), 160);
  }

  function sfxWarn() {
    playTone(220, 0.18, "sawtooth", 0.08);
  }

  function sfxClick() {
    playTone(440, 0.05, "sine", 0.08);
  }

  // --- Game Data & Constants ---
  const ILLNESSES = [
    { id: "fever", label: "Fever", color: "#ff6b6b", medColor: "#ff5252", icon: "🌡️", medName: "Fever Syrup", reward: 40 },
    { id: "cough", label: "Cough", color: "#4ecdc4", medColor: "#26a69a", icon: "💊", medName: "Cough Drops", reward: 45 },
    { id: "injury", label: "Injury", color: "#ffa94d", medColor: "#ff922b", icon: "🩹", medName: "Bandage Kit", reward: 50 },
    { id: "checkup", label: "Checkup", color: "#748ffc", medColor: "#5c7cfa", icon: "🩺", medName: "Stethoscope", reward: 35 },
  ];

  const WAITING_SEATS = [
    { x: 64, y: 270 },
    { x: 118, y: 270 },
    { x: 64, y: 330 },
    { x: 118, y: 330 },
    { x: 64, y: 390 },
    { x: 118, y: 390 },
    { x: 64, y: 450 },
    { x: 118, y: 450 },
  ];

  const BEDS = [
    { id: 0, x: 660, y: 140, w: 96, h: 54, patient: null, room: "emergency" },
    { id: 1, x: 810, y: 140, w: 96, h: 54, patient: null, room: "emergency" },
    { id: 2, x: 735, y: 310, w: 102, h: 56, patient: null, room: "treatment1" },
    { id: 3, x: 735, y: 475, w: 102, h: 56, patient: null, room: "treatment2" },
  ];

  const PHARMACY_COUNTERS = [
    { illnessId: "fever", x: 315, y: 472, w: 58, h: 48 },
    { illnessId: "cough", x: 385, y: 472, w: 58, h: 48 },
    { illnessId: "injury", x: 455, y: 472, w: 58, h: 48 },
    { illnessId: "checkup", x: 525, y: 472, w: 58, h: 48 },
  ];

  const ENTRANCE = { x: 44, y: 530 };

  // Walls / Obstacles for simple AABB collision
  const OBSTACLES = [
    { x: 0, y: 0, w: HOSPITAL_W, h: 72 }, // Top outer wall + HUD
    { x: 0, y: H - 20, w: HOSPITAL_W, h: 20 }, // Bottom outer wall
    { x: 0, y: 0, w: 20, h: H }, // Left outer wall
    { x: HOSPITAL_W - 20, y: 0, w: 20, h: H }, // Right outer wall
    // Interior partition walls (with doorways!)
    { x: 248, y: 72, w: 14, h: 155 }, // Waiting/Reception divider top
    { x: 248, y: 325, w: 14, h: 165 }, // Waiting/Reception divider bottom
    // Right-side rooms vertical divider (3 doorways: Emergency, Treatment 1, Treatment 2)
    { x: 600, y: 72, w: 14, h: 53 },   // Above Emergency door
    { x: 600, y: 195, w: 14, h: 100 }, // Between Emergency & Treatment 1 doors
    { x: 600, y: 365, w: 14, h: 90 },  // Between Treatment 1 & Treatment 2 doors
    { x: 600, y: 525, w: 14, h: 55 },  // Below Treatment 2 door
    // Horizontal walls separating Emergency Room, Treatment Room 1, and Treatment Room 2
    { x: 614, y: 240, w: 326, h: 12 },
    { x: 614, y: 408, w: 326, h: 12 },
    // Furniture colliders
    { x: 168, y: 120, w: 60, h: 110 }, // Reception desk
    { x: 310, y: 105, w: 95, h: 52 }, // Doctor's station desk
    { x: 455, y: 105, w: 110, h: 52 }, // Nurse's station desk
    { x: 295, y: 465, w: 300, h: 64 }, // Pharmacy counter block
  ];

  // --- Game State ---
  let state = "menu"; // "menu" | "playing" | "paused" | "gameover"
  let keys = {};
  let score = 0;
  let coins = 100;
  let day = 1;
  let reputation = 5; // Max 5 hearts
  let patientsCured = 0;
  let targetPatients = 5;
  let medicalResources = 10;
  const maxResources = 10;
  let spawnTimer = 2.0;
  let dayTimer = 120;
  let time = 0;

  let patientCounter = 100;

  let player = {
    id: "DR-1",
    x: 360,
    y: 280,
    r: 18,
    speed: 225,
    carrying: null, // illnessId or null
    escorting: null, // patient object or null
    facing: 1, // 1 right, -1 left
    walkPhase: 0,
    targetX: null,
    targetY: null,
  };

  let aiDoctor = {
    id: "DR-2",
    x: 355,
    y: 195,
    r: 17,
    speed: 140,
    carrying: null,
    targetBed: null,
    assignedPatient: null,
    walkPhase: 0,
    skinTone: "#f1c27d",
    hairColor: "#4a3728",
  };

  let nurses = [
    {
      id: "NR-1",
      x: 505,
      y: 195,
      r: 16,
      speed: 145,
      carrying: null,
      targetBed: null,
      walkPhase: 0,
      shirtColor: "#f472b6",
      hairColor: "#1e293b",
    },
    {
      id: "NR-2",
      x: 535,
      y: 245,
      r: 16,
      speed: 145,
      carrying: null,
      targetBed: null,
      walkPhase: 0,
      shirtColor: "#38bdf8",
      hairColor: "#92400e",
    },
  ];

  let patients = [];
  let particles = [];
  let floatingTexts = [];
  let mouseX = -100;
  let mouseY = -100;
  let selectedPatientId = null;
  let selectedDoctorId = null; // "DR-1" | "DR-2"
  let selectedNurseId = null;  // "NR-1" | "NR-2"
  let panelCards = [];
  let lightsOn = true;
  let emergencyMode = false;
  let powerMode = "NORMAL"; // "NORMAL" | "LOW"

  // UI clickable regions on canvas
  const uiButtons = {
    start: { x: W / 2 - 110, y: 360, w: 220, h: 54 },
    restart: { x: W / 2 - 110, y: 370, w: 220, h: 54 },
    victoryReplay: { x: W / 2 - 200, y: 370, w: 185, h: 52 },
    victoryNext: { x: W / 2 + 15, y: 370, w: 185, h: 52 },
    mute: { x: W - 150, y: 14, w: 34, h: 36 },
    volumeSlider: { x: W - 110, y: 24, w: 56, h: 16 },
    pause: { x: W - 46, y: 14, w: 34, h: 36 },
    restartHud: { x: W - 190, y: 14, w: 34, h: 36 },
    lightSwitch: { x: 580, y: 16, w: 68, h: 32 },
    emergSwitch: { x: 654, y: 16, w: 78, h: 32 },
    powerSwitch: { x: 738, y: 16, w: 80, h: 32 },
    hireNurse: { x: 640, y: 542, w: 145, h: 38 },
    upgradeSpeed: { x: 795, y: 542, w: 145, h: 38 },
    doc1Btn: { x: HOSPITAL_W + 10, y: H - 156, w: 96, h: 34 },
    doc2Btn: { x: HOSPITAL_W + 114, y: H - 156, w: 96, h: 34 },
    nurse1Btn: { x: HOSPITAL_W + 10, y: H - 98, w: 96, h: 34 },
    nurse2Btn: { x: HOSPITAL_W + 114, y: H - 98, w: 96, h: 34 },
    assignDoctor: { x: HOSPITAL_W + 10, y: H - 48, w: W - HOSPITAL_W - 20, h: 36 },
  };

  function resetGame(level = 1) {
    score = level === 1 ? 0 : score;
    coins = level === 1 ? 100 : coins;
    day = level;
    reputation = 5;
    patientsCured = 0;
    targetPatients = level === 1 ? 5 : 8;
    medicalResources = 10;
    spawnTimer = 0.4;
    dayTimer = 120;
    patients = [];
    particles = [];
    floatingTexts = [];
    BEDS.forEach((b) => (b.patient = null));

    player.x = 360;
    player.y = 280;
    player.speed = 225;
    player.carrying = null;
    player.escorting = null;
    player.targetX = null;
    player.targetY = null;

    aiDoctor.x = 355;
    aiDoctor.y = 195;
    aiDoctor.carrying = null;
    aiDoctor.targetBed = null;
    aiDoctor.assignedPatient = null;

    nurses[0].x = 505;
    nurses[0].y = 195;
    nurses[0].carrying = null;
    nurses[0].targetBed = null;

    nurses[1].x = 535;
    nurses[1].y = 245;
    nurses[1].carrying = null;
    nurses[1].targetBed = null;
    patientCounter = 100;
  }

  // --- Helpers ---
  function dist(ax, ay, bx, by) {
    return Math.hypot(ax - bx, ay - by);
  }

  function addFloatingText(x, y, text, color = "#2b8a3e") {
    floatingTexts.push({ x, y, text, color, life: 1.2, maxLife: 1.2 });
  }

  function spawnParticles(x, y, color, count = 12) {
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const spd = 40 + Math.random() * 90;
      particles.push({
        x,
        y,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd,
        r: 3 + Math.random() * 3,
        color,
        life: 0.6 + Math.random() * 0.3,
        maxLife: 0.9,
      });
    }
  }

  function circleRectCollide(cx, cy, cr, rx, ry, rw, rh) {
    const closestX = Math.max(rx, Math.min(cx, rx + rw));
    const closestY = Math.max(ry, Math.min(cy, ry + rh));
    return dist(cx, cy, closestX, closestY) < cr;
  }

  function canMoveTo(x, y, r) {
    for (const obs of OBSTACLES) {
      if (circleRectCollide(x, y, r, obs.x, obs.y, obs.w, obs.h)) {
        return false;
      }
    }
    return true;
  }

  function moveEntity(ent, dx, dy) {
    if (dx !== 0 && canMoveTo(ent.x + dx, ent.y, ent.r)) {
      ent.x += dx;
    }
    if (dy !== 0 && canMoveTo(ent.x, ent.y + dy, ent.r)) {
      ent.y += dy;
    }
  }

  // --- Patient Spawning & AI ---
  function spawnPatient() {
    const waitingCount = patients.filter((p) => p.state === "entering" || p.state === "waiting").length;
    if (waitingCount >= WAITING_SEATS.length) {
      sfxWarn();
      addFloatingText(135, 118, "⚠ Waiting Area Full (8/8)!", "#ef4444");
      return;
    }
    const freeSeatIndex = waitingCount;

    const illness = ILLNESSES[Math.floor(Math.random() * ILLNESSES.length)];
    const seat = WAITING_SEATS[freeSeatIndex];
    const maxPatience = Math.max(18, 32 - day * 1.5);

    patientCounter += 1;
    const names = ["Maya", "Liam", "Noah", "Aria", "Ethan", "Zoe", "Leo", "Chloe", "Omar", "Nora", "Ava", "Eli"];
    const skinTones = ["#fde68a", "#f1c27d", "#e0ac69", "#c68642", "#8d5524"];
    const hairColors = ["#1e293b", "#78350f", "#d97706", "#dc2626", "#475569"];
    const hairStyles = ["short", "spiky", "bun", "bob"];
    const accessories = ["none", "none", "glasses", "hat"];
    const urgencies = [
      { level: "LOW", color: "#22c55e", rank: 1, points: 10 },
      { level: "MEDIUM", color: "#eab308", rank: 2, points: 20 },
      { level: "HIGH", color: "#ef4444", rank: 3, points: 30 },
    ];
    const urgency = urgencies[Math.floor(Math.random() * urgencies.length)];

    patients.push({
      id: `P-${patientCounter}`,
      name: names[Math.floor(Math.random() * names.length)],
      age: 18 + Math.floor(Math.random() * 55),
      urgency,
      x: ENTRANCE.x,
      y: ENTRANCE.y,
      r: 15,
      illness,
      state: "entering", // "entering" | "waiting" | "escorted" | "in_bed" | "leaving"
      seatIndex: freeSeatIndex,
      targetX: seat.x,
      targetY: seat.y,
      bed: null,
      patience: maxPatience,
      maxPatience,
      shirtColor: ["#5c7cfa", "#20c997", "#ff922b", "#f06595", "#845ef7"][Math.floor(Math.random() * 5)],
      skinTone: skinTones[Math.floor(Math.random() * skinTones.length)],
      hairColor: hairColors[Math.floor(Math.random() * hairColors.length)],
      hairStyle: hairStyles[Math.floor(Math.random() * hairStyles.length)],
      accessory: accessories[Math.floor(Math.random() * accessories.length)],
      walkPhase: 0,
    });
  }

  // --- Interaction Logic ---
  function interact() {
    if (state !== "playing") return;

    // 1. Check if near a Pharmacy counter to pick up medicine
    for (const counter of PHARMACY_COUNTERS) {
      const cx = counter.x + counter.w / 2;
      const cy = counter.y + counter.h / 2;
      if (dist(player.x, player.y, cx, cy) < 68) {
        player.carrying = counter.illnessId;
        sfxPickup();
        const ill = ILLNESSES.find((i) => i.id === counter.illnessId);
        addFloatingText(player.x, player.y - 24, `Picked up ${ill.medName}`, ill.medColor);
        return;
      }
    }

    // 2. If escorting a patient, place them in a nearby empty bed
    if (player.escorting) {
      for (const bed of BEDS) {
        if (!bed.patient && dist(player.x, player.y, bed.x + bed.w / 2, bed.y + bed.h / 2) < 82) {
          const p = player.escorting;
          player.escorting = null;
          bed.patient = p;
          p.bed = bed;
          p.state = "in_bed";
          p.x = bed.x + bed.w / 2;
          p.y = bed.y + bed.h / 2 - 4;
          p.patience = p.maxPatience; // Reset patience once admitted
          sfxPickup();
          addFloatingText(bed.x + bed.w / 2, bed.y - 10, "Admitted!", "#1971c2");
          return;
        }
      }
    }

    // 3. Check if near a patient in a bed to treat them
    for (const bed of BEDS) {
      if (bed.patient && dist(player.x, player.y, bed.x + bed.w / 2, bed.y + bed.h / 2) < 82) {
        const p = bed.patient;
        if (player.carrying === p.illness.id) {
          // Cure patient!
          curePatient(p, bed);
          player.carrying = null;
          return;
        } else {
          addFloatingText(
            bed.x + bed.w / 2,
            bed.y - 14,
            `Needs ${p.illness.medName}!`,
            "#e03131"
          );
          sfxWarn();
          return;
        }
      }
    }

    // 4. Check if near a waiting patient to escort them
    if (!player.escorting) {
      const hasEmptyBed = BEDS.some((b) => !b.patient);
      for (const p of patients) {
        if (p.state === "waiting" && dist(player.x, player.y, p.x, p.y) < 68) {
          if (!hasEmptyBed) {
            addFloatingText(player.x, player.y - 24, "No empty beds!", "#e03131");
            sfxWarn();
            return;
          }
          p.state = "escorted";
          player.escorting = p;
          sfxPickup();
          addFloatingText(p.x, p.y - 24, "Follow me!", "#1971c2");
          return;
        }
      }
    }
  }

  function findBedForPatient(p) {
    if (p.urgency.level === "HIGH") {
      return BEDS.find((b) => !b.patient && b.room === "emergency") || null;
    }
    return BEDS.find((b) => !b.patient && (b.room === "treatment1" || b.room === "treatment2")) || null;
  }

  function curePatient(p, bed) {
    bed.patient = null;
    p.bed = null;
    p.state = "leaving";
    p.targetX = ENTRANCE.x;
    p.targetY = ENTRANCE.y;
    if (aiDoctor.assignedPatient === p) {
      aiDoctor.assignedPatient = null;
      aiDoctor.targetBed = null;
      aiDoctor.carrying = null;
    }
    nurses.forEach((n) => {
      if (n.assignedPatient === p) {
        n.assignedPatient = null;
        n.targetBed = null;
        n.carrying = null;
      }
    });
    if (selectedPatientId === p.id) selectedPatientId = null;

    const reward = p.illness.reward + (day - 1) * 5;
    const basePts = p.urgency.points;
    const bonusPts = p.speedBonus || 0;
    const totalPts = basePts + bonusPts;
    coins += reward;
    score += totalPts;
    patientsCured += 1;
    medicalResources = Math.max(0, medicalResources - 1);

    sfxCure();
    spawnParticles(bed.x + bed.w / 2, bed.y + bed.h / 2, "#51cf66", 16);
    addFloatingText(
      bed.x + bed.w / 2,
      bed.y - 12,
      bonusPts > 0 ? `+${totalPts} pts (Speed +5!)` : `+${totalPts} pts!`,
      "#2b8a3e"
    );

    if (patientsCured >= targetPatients) {
      state = "victory";
      sfxCure();
      return;
    }

    if (medicalResources <= 3) {
      sfxWarn();
      addFloatingText(HOSPITAL_W / 2, 105, `⚠ Low Medical Resources (${medicalResources}/${maxResources})!`, "#ef4444");
    }
  }

  // --- Staff AI (AI Doctor + 2 Nurses) ---
  function isBedClaimedByOther(bed, self) {
    if (self !== aiDoctor && aiDoctor.targetBed === bed) return true;
    return nurses.some((n) => n !== self && n.targetBed === bed);
  }

  function updateStaffMember(staff, dt) {
    // If AI Doctor is assigned to a specific waiting patient, escort/admit them first
    if (staff === aiDoctor && aiDoctor.assignedPatient) {
      const ap = aiDoctor.assignedPatient;
      if (ap.state === "leaving" || !patients.includes(ap)) {
        aiDoctor.assignedPatient = null;
      } else if (ap.state === "waiting") {
        const emptyBed = BEDS.find((b) => !b.patient);
        if (emptyBed) {
          const dx = ap.x - staff.x;
          const dy = ap.y - staff.y;
          const d = Math.hypot(dx, dy);
          if (d > 28) {
            moveEntity(staff, (dx / d) * staff.speed * dt, (dy / d) * staff.speed * dt);
            staff.walkPhase += dt * 10;
            staff.isMoving = true;
          } else {
            emptyBed.patient = ap;
            ap.bed = emptyBed;
            ap.state = "in_bed";
            ap.x = emptyBed.x + emptyBed.w / 2;
            ap.y = emptyBed.y + emptyBed.h / 2 - 4;
            ap.patience = ap.maxPatience;
            staff.targetBed = emptyBed;
            sfxPickup();
            addFloatingText(emptyBed.x + emptyBed.w / 2, emptyBed.y - 10, "DR-2 Admitted!", "#0284c7");
          }
          return;
        }
      } else if (ap.state === "in_bed" && ap.bed) {
        staff.targetBed = ap.bed;
      }
    }

    if (!staff.targetBed || !staff.targetBed.patient) {
      const candidateBeds = BEDS.filter(
        (b) =>
          b.patient &&
          (b.patient.state === "in_bed" || b.patient.state === "checking") &&
          !isBedClaimedByOther(b, staff)
      ).sort((a, b) => b.patient.urgency.rank - a.patient.urgency.rank);
      staff.targetBed = candidateBeds[0] || null;
    }

    if (!staff.targetBed) return;

    const neededIllness = staff.targetBed.patient.illness.id;
    let tx, ty;

    if (staff.carrying !== neededIllness) {
      const counter = PHARMACY_COUNTERS.find((c) => c.illnessId === neededIllness);
      tx = counter.x + counter.w / 2;
      ty = counter.y - 18;
      if (dist(staff.x, staff.y, tx, ty) < 26) {
        staff.carrying = neededIllness;
      }
    } else {
      tx = staff.targetBed.x + staff.targetBed.w / 2;
      ty = staff.targetBed.y + staff.targetBed.h + 18;
      if (dist(staff.x, staff.y, tx, ty) < 30) {
        curePatient(staff.targetBed.patient, staff.targetBed);
        staff.carrying = null;
        staff.targetBed = null;
        return;
      }
    }

    const dx = tx - staff.x;
    const dy = ty - staff.y;
    const d = Math.hypot(dx, dy);
    if (d > 2) {
      moveEntity(staff, (dx / d) * staff.speed * dt, (dy / d) * staff.speed * dt);
      staff.walkPhase += dt * 10;
      staff.isMoving = true;
    } else {
      staff.isMoving = false;
    }
  }

  // --- Update Loop ---
  function update(dt) {
    time += dt;
    if (state !== "playing") return;

    // Level 1 countdown timer (120 seconds)
    dayTimer -= dt;
    if (dayTimer <= 0) {
      dayTimer = 0;
      if (patientsCured >= targetPatients) {
        state = "victory";
        sfxCure();
      } else {
        state = "gameover";
        sfxWarn();
      }
      return;
    }

    // Spawn patients
    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnPatient();
      spawnTimer = Math.max(2.2, 6.0 - day * 0.45);
    }

    // Player movement (WASD / Arrows / Click-to-move)
    let vx = 0;
    let vy = 0;
    if (keys["ArrowUp"] || keys["KeyW"]) vy -= 1;
    if (keys["ArrowDown"] || keys["KeyS"]) vy += 1;
    if (keys["ArrowLeft"] || keys["KeyA"]) vx -= 1;
    if (keys["ArrowRight"] || keys["KeyD"]) vx += 1;

    // Staff & Player movement state
    let pMoving = false;
    if (vx !== 0 || vy !== 0) {
      player.targetX = null;
      player.targetY = null;
      const len = Math.hypot(vx, vy);
      vx /= len;
      vy /= len;
      moveEntity(player, vx * player.speed * dt, vy * player.speed * dt);
      if (vx !== 0) player.facing = vx > 0 ? 1 : -1;
      player.walkPhase += dt * 12;
      pMoving = true;
    } else if (player.targetX !== null && player.targetY !== null) {
      const dx = player.targetX - player.x;
      const dy = player.targetY - player.y;
      const d = Math.hypot(dx, dy);
      if (d > 6) {
        moveEntity(player, (dx / d) * player.speed * dt, (dy / d) * player.speed * dt);
        if (Math.abs(dx) > 2) player.facing = dx > 0 ? 1 : -1;
        player.walkPhase += dt * 12;
        pMoving = true;
      } else {
        player.targetX = null;
        player.targetY = null;
      }
    }
    player.isMoving = pMoving;

    // Arrange waiting patients by medical urgency (HIGH -> MEDIUM -> LOW)
    const waitingQueue = patients
      .filter((p) => p.state === "waiting" || p.state === "entering")
      .sort((a, b) => b.urgency.rank - a.urgency.rank);
    waitingQueue.forEach((p, idx) => {
      if (WAITING_SEATS[idx]) {
        p.seatIndex = idx;
        p.targetX = WAITING_SEATS[idx].x;
        p.targetY = WAITING_SEATS[idx].y;
        if (p.state === "waiting" && dist(p.x, p.y, p.targetX, p.targetY) > 4) {
          const dx = p.targetX - p.x;
          const dy = p.targetY - p.y;
          const d = Math.hypot(dx, dy);
          p.x += (dx / d) * 95 * dt;
          p.y += (dy / d) * 95 * dt;
          p.walkPhase += dt * 8;
          p.isMoving = true;
        }
      }
    });

    // Update Staff (Doctor 2 + Nurses 1 & 2)
    updateStaffMember(aiDoctor, dt);
    nurses.forEach((n) => updateStaffMember(n, dt));

    // Update Patients
    for (let i = patients.length - 1; i >= 0; i--) {
      const p = patients[i];
      p.isMoving = false;
      if (p.state === "entering") {
        const dx = p.targetX - p.x;
        const dy = p.targetY - p.y;
        const d = Math.hypot(dx, dy);
        if (d > 4) {
          p.x += (dx / d) * 110 * dt;
          p.y += (dy / d) * 110 * dt;
          p.walkPhase += dt * 9;
          p.isMoving = true;
        } else {
          p.state = "waiting";
        }
      } else if (p.state === "walking_to_bed" && p.bed) {
        const tx = p.bed.x + p.bed.w / 2;
        const ty = p.bed.y + p.bed.h / 2 - 4;
        const dx = tx - p.x;
        const dy = ty - p.y;
        const d = Math.hypot(dx, dy);
        if (d > 4) {
          p.x += (dx / d) * 145 * dt;
          p.y += (dy / d) * 145 * dt;
          p.walkPhase += dt * 10;
          p.isMoving = true;
        } else {
          p.x = tx;
          p.y = ty;
          p.state = "checking";
          p.checkTimer = 3 + Math.random() * 2; // 3-5 seconds fast checkup
          p.speedBonus = (p.waitElapsed || 0) <= 15 ? 5 : 0;
          p.patience = p.maxPatience;
        }
      } else if (p.state === "checking") {
        p.checkTimer -= dt;
        if (p.checkTimer <= 0) {
          p.state = "in_bed";
          p.treatmentTimer = 10;
          addFloatingText(p.x, p.y - 24, "Checked! Treating...", "#0284c7");
        }
      } else if (p.state === "escorted") {
        const dx = player.x - 26 * player.facing - p.x;
        const dy = player.y + 10 - p.y;
        const d = Math.hypot(dx, dy);
        if (d > 6) {
          p.x += (dx / d) * 190 * dt;
          p.y += (dy / d) * 190 * dt;
          p.walkPhase += dt * 11;
          p.isMoving = true;
        }
      } else if (p.state === "in_bed") {
        p.treatmentTimer = (p.treatmentTimer ?? 10) - dt;
        if (p.treatmentTimer <= 0) {
          curePatient(p, p.bed);
        }
      } else if (p.state === "waiting") {
        p.waitElapsed = (p.waitElapsed || 0) + dt;
        p.patience -= dt;
        if (p.patience <= 0) {
          // Patient lost patience!
          if (p.bed) p.bed.patient = null;
          p.state = "leaving";
          p.targetX = ENTRANCE.x;
          p.targetY = ENTRANCE.y;
          reputation -= 1;
          sfxWarn();
          addFloatingText(p.x, p.y - 20, "Lost Patience! -1 ❤️", "#e03131");
          if (reputation <= 0) {
            state = "gameover";
          }
        }
      } else if (p.state === "leaving") {
        const dx = p.targetX - p.x;
        const dy = p.targetY - p.y;
        const d = Math.hypot(dx, dy);
        if (d > 6) {
          p.x += (dx / d) * 140 * dt;
          p.y += (dy / d) * 140 * dt;
          p.walkPhase += dt * 10;
        } else {
          patients.splice(i, 1);
        }
      }
    }

    // Update Particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const pt = particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.life -= dt;
      if (pt.life <= 0) particles.splice(i, 1);
    }

    // Update Floating Texts
    for (let i = floatingTexts.length - 1; i >= 0; i--) {
      const ft = floatingTexts[i];
      ft.y -= 28 * dt;
      ft.life -= dt;
      if (ft.life <= 0) floatingTexts.splice(i, 1);
    }
  }

  // --- Drawing Functions ---
  function drawRoundedRect(x, y, w, h, r, fill, stroke = null) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  function drawHospitalFloor() {
    // Base floor
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(0, 0, W, H);

    // Zone 1: Reception & Waiting Area (Left) - Soft Sky Blue Tiles
    ctx.fillStyle = "#eff6ff";
    ctx.fillRect(20, 72, 228, H - 92);

    // Zone 2: Central Hall (Doctor's Station, Nurse's Station, Pharmacy) - Warm Mint/Cream Tiles
    ctx.fillStyle = "#f0fdf4";
    ctx.fillRect(262, 72, 338, H - 92);

    // Zone 3A: Emergency Room (Top-Right) - Soft Coral/Red Tint
    ctx.fillStyle = "#fef2f2";
    ctx.fillRect(614, 72, HOSPITAL_W - 634, 168);

    // Zone 3B: Normal Treatment Room 1 (Mid-Right) - Soft Aqua Tint
    ctx.fillStyle = "#ecfeff";
    ctx.fillRect(614, 252, HOSPITAL_W - 634, 156);

    // Zone 3C: Normal Treatment Room 2 (Bottom-Right) - Soft Lavender/Blue Tint
    ctx.fillStyle = "#eff6ff";
    ctx.fillRect(614, 420, HOSPITAL_W - 634, H - 440);

    // Crisp Tiled Floor Pattern (40x40 checkerboard + grout)
    const tileSize = 36;
    for (let x = 20; x < HOSPITAL_W - 20; x += tileSize) {
      for (let y = 72; y < H - 20; y += tileSize) {
        if (((Math.floor(x / tileSize) + Math.floor(y / tileSize)) % 2) === 0) {
          ctx.fillStyle = "rgba(255, 255, 255, 0.45)";
          ctx.fillRect(x, y, tileSize, tileSize);
        }
        ctx.strokeStyle = "rgba(148, 163, 184, 0.22)";
        ctx.lineWidth = 1;
        ctx.strokeRect(x, y, tileSize, tileSize);
      }
    }

    // Zone Banners / Floor Labels
    const waitingCount = patients.filter((p) => p.state === "entering" || p.state === "waiting").length;
    const isWaitingFull = waitingCount >= WAITING_SEATS.length;
    ctx.font = "bold 12px Segoe UI, sans-serif";
    ctx.fillStyle = isWaitingFull ? "#dc2626" : "#1d4ed8";
    ctx.fillText(`RECEPTION & WAITING (${waitingCount}/8)`, 30, 96);
    if (isWaitingFull) {
      ctx.fillStyle = "#dc2626";
      ctx.font = "bold 10px Segoe UI, sans-serif";
      ctx.fillText("⚠ WAITING AREA FULL!", 30, 110);
    }

    ctx.fillStyle = "#047857";
    ctx.fillText("DOCTOR'S STATION", 300, 96);
    ctx.fillStyle = "#0e7490";
    ctx.fillText("NURSE'S STATION", 455, 96);

    ctx.fillStyle = "#065f46";
    ctx.fillText("PHARMACY", 408, 456);

    ctx.fillStyle = "#dc2626";
    ctx.fillText("🚨 EMERGENCY ROOM", 710, 96);

    ctx.fillStyle = "#0f766e";
    ctx.fillText("TREATMENT ROOM 1", 715, 274);

    ctx.fillStyle = "#1d4ed8";
    ctx.fillText("TREATMENT ROOM 2", 715, 442);

    // --- Walls ---
    ctx.fillStyle = "#334155";
    // Outer walls
    ctx.fillRect(0, 64, HOSPITAL_W, 10); // Top wall below HUD
    ctx.fillRect(0, H - 20, HOSPITAL_W, 20); // Bottom wall
    ctx.fillRect(0, 64, 20, H - 64); // Left wall
    ctx.fillRect(HOSPITAL_W - 20, 64, 20, H - 64); // Right wall

    // Interior partition walls
    const interiorWalls = [
      { x: 248, y: 72, w: 14, h: 155 },
      { x: 248, y: 325, w: 14, h: 165 },
      { x: 600, y: 72, w: 14, h: 53 },
      { x: 600, y: 195, w: 14, h: 100 },
      { x: 600, y: 365, w: 14, h: 90 },
      { x: 600, y: 525, w: 14, h: 55 },
      { x: 614, y: 240, w: 326, h: 12 },
      { x: 614, y: 408, w: 326, h: 12 },
    ];
    interiorWalls.forEach((w) => {
      ctx.fillStyle = "#475569";
      ctx.fillRect(w.x, w.y, w.w, w.h);
      ctx.fillStyle = "#94a3b8";
      ctx.fillRect(w.x + 2, w.y + 2, w.w - 4, w.h - 4);
    });

    // --- Windows on Outer Walls ---
    const drawWindow = (x, y, w, h) => {
      ctx.fillStyle = "#0ea5e9";
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = "#bae6fd";
      ctx.fillRect(x + 2, y + 2, w - 4, h - 4);
      // Glass reflection
      ctx.fillStyle = "rgba(255,255,255,0.7)";
      ctx.fillRect(x + 4, y + 3, w * 0.35, h - 6);
    };
    // Bottom wall windows
    drawWindow(130, H - 16, 70, 10);
    drawWindow(320, H - 16, 80, 10);
    drawWindow(480, H - 16, 80, 10);
    drawWindow(700, H - 16, 90, 10);
    // Right wall windows
    drawWindow(HOSPITAL_W - 16, 150, 10, 80);
    drawWindow(HOSPITAL_W - 16, 330, 10, 80);
    // Left wall windows
    drawWindow(4, 150, 10, 75);
    drawWindow(4, 320, 10, 75);

    // --- Doors ---
    // Main Entrance Double Glass Doors (Bottom-Left)
    drawRoundedRect(26, H - 22, 62, 18, 3, "#38bdf8", "#0284c7");
    ctx.fillStyle = "#e0f2fe";
    ctx.fillRect(30, H - 19, 25, 12);
    ctx.fillRect(59, H - 19, 25, 12);
    // Welcome Mat
    drawRoundedRect(28, 534, 58, 34, 6, "#1e293b");
    ctx.fillStyle = "#f8fafc";
    ctx.font = "bold 10px Segoe UI, sans-serif";
    ctx.fillText("WELCOME", 33, 555);

    // Interior Doorways (Door frames + open door leaf)
    const drawDoorway = (x, y1, y2) => {
      ctx.fillStyle = "#cbd5e1";
      ctx.fillRect(x - 2, y1 - 4, 18, 6);
      ctx.fillRect(x - 2, y2 - 2, 18, 6);
      // Open door leaf
      ctx.fillStyle = "#94a3b8";
      ctx.fillRect(x + 12, y1, 28, 5);
    };
    drawDoorway(248, 227, 325);
    drawDoorway(600, 125, 195); // Emergency Room door
    drawDoorway(600, 295, 365); // Treatment Room 1 door
    drawDoorway(600, 455, 525); // Treatment Room 2 door
  }

  function drawPlant(x, y) {
    ctx.fillStyle = "#b45309";
    ctx.beginPath();
    ctx.arc(x, y, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#16a34a";
    ctx.beginPath();
    ctx.arc(x - 5, y - 4, 7, 0, Math.PI * 2);
    ctx.arc(x + 5, y - 4, 7, 0, Math.PI * 2);
    ctx.arc(x, y + 4, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#4ade80";
    ctx.beginPath();
    ctx.arc(x, y - 2, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawFurniture() {
    // Potted Plants for a welcoming, colourful look
    drawPlant(42, 120);
    drawPlant(228, 468);
    drawPlant(282, 120);
    drawPlant(630, 468);
    drawPlant(920, 120);

    // Waiting Chairs (colourful cushioned chairs)
    WAITING_SEATS.forEach((s) => {
      drawRoundedRect(s.x - 18, s.y - 14, 36, 28, 7, "#60a5fa", "#1d4ed8");
      drawRoundedRect(s.x - 18, s.y - 18, 36, 9, 4, "#2563eb");
    });

    // Coffee Table in Waiting Area
    drawRoundedRect(138, 315, 36, 70, 8, "#fde68a", "#d97706");
    drawRoundedRect(146, 326, 20, 14, 2, "#ef4444"); // Magazine
    drawRoundedRect(148, 352, 16, 20, 2, "#3b82f6"); // Brochure

    // Reception Desk (with monitor & red cross)
    drawRoundedRect(168, 120, 60, 110, 10, "#e2e8f0", "#475569");
    drawRoundedRect(176, 134, 22, 16, 3, "#0f172a"); // Monitor
    drawRoundedRect(179, 137, 16, 10, 2, "#38bdf8"); // Screen
    ctx.fillStyle = "#ef4444";
    ctx.fillRect(198, 185, 14, 4);
    ctx.fillRect(203, 180, 4, 14);

    // Doctor's Station Desk
    drawRoundedRect(310, 105, 95, 52, 8, "#fef3c7", "#b45309");
    drawRoundedRect(322, 114, 26, 18, 3, "#0f172a"); // Laptop
    drawRoundedRect(325, 117, 20, 12, 2, "#60a5fa");
    drawRoundedRect(362, 116, 22, 28, 2, "#ffffff", "#94a3b8"); // Medical chart
    // Doctor's Chair
    drawRoundedRect(344, 162, 26, 16, 6, "#3b82f6", "#1d4ed8");

    // Nurse's Station Desk
    drawRoundedRect(455, 105, 110, 52, 8, "#e0f2fe", "#0284c7");
    drawRoundedRect(468, 114, 24, 18, 3, "#0f172a"); // Vitals monitor
    drawRoundedRect(471, 117, 18, 12, 2, "#22c55e");
    drawRoundedRect(508, 116, 36, 24, 4, "#ffffff", "#ef4444"); // First aid kit
    ctx.fillStyle = "#ef4444";
    ctx.fillRect(520, 126, 12, 4);
    ctx.fillRect(524, 122, 4, 12);

    // Pharmacy Counters
    PHARMACY_COUNTERS.forEach((c) => {
      const ill = ILLNESSES.find((i) => i.id === c.illnessId);
      drawRoundedRect(c.x, c.y, c.w, c.h, 8, "#ffffff", ill.medColor);
      ctx.font = "20px Segoe UI, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(ill.icon, c.x + c.w / 2, c.y + 28);
      ctx.font = "bold 9px Segoe UI, sans-serif";
      ctx.fillStyle = "#334155";
      ctx.fillText(ill.label.toUpperCase(), c.x + c.w / 2, c.y + 42);
      ctx.textAlign = "left";
    });

    // Hospital Beds + IV Stands
    BEDS.forEach((b) => {
      // Bed frame
      drawRoundedRect(b.x, b.y, b.w, b.h, 8, "#ffffff", "#64748b");
      // Pillow
      drawRoundedRect(b.x + 6, b.y + 8, 20, b.h - 16, 4, "#e2e8f0");
      // Blanket
      drawRoundedRect(b.x + 32, b.y + 4, b.w - 36, b.h - 8, 6, b.patient ? "#7dd3fc" : "#e0f2fe");
      // Red Cross on bed
      ctx.fillStyle = "#ef4444";
      ctx.fillRect(b.x + b.w - 22, b.y + b.h / 2 - 2, 10, 4);
      ctx.fillRect(b.x + b.w - 19, b.y + b.h / 2 - 5, 4, 10);
      // IV Stand next to bed
      ctx.fillStyle = "#94a3b8";
      ctx.beginPath();
      ctx.arc(b.x - 10, b.y + 12, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#38bdf8";
      ctx.fillRect(b.x - 12, b.y + 4, 4, 7);
    });
  }

  function drawCharacter(x, y, r, color, walkPhase, options = {}) {
    const {
      isDoctor = false,
      isNurse = false,
      carrying = null,
      skinTone = "#fde68a",
      hairColor = "#1e293b",
      hairStyle = "short",
      accessory = "none",
      mood = "neutral", // "neutral" | "sick" | "happy"
      badgeId = null,
      isMoving = false,
    } = options;

    // Seed for natural staggered idle & blinking
    const seed = badgeId ? badgeId.charCodeAt(badgeId.length - 1) * 0.7 : 0;
    const walkBob = isMoving ? Math.sin(walkPhase) * 2.8 : 0;
    const idleBreath = !isMoving ? Math.sin(time * 3.2 + seed) * 1.1 : 0;
    const bob = walkBob + idleBreath;
    const footOffset = isMoving ? Math.sin(walkPhase) * 4.5 : 0;
    const armSwing = isMoving ? Math.sin(walkPhase) * 3.5 : Math.sin(time * 2.5 + seed) * 0.6;
    const isBlinking = ((time + seed) % 3.6) < 0.14;

    // Shadow
    ctx.fillStyle = "rgba(15, 23, 42, 0.18)";
    ctx.beginPath();
    ctx.ellipse(x, y + r - 1, r * 0.85, r * 0.38, 0, 0, Math.PI * 2);
    ctx.fill();

    // Animated Cartoon Feet
    ctx.fillStyle = "#334155";
    ctx.beginPath();
    ctx.arc(x - 6, y + r - 2 + footOffset * 0.45, 4, 0, Math.PI * 2);
    ctx.arc(x + 6, y + r - 2 - footOffset * 0.45, 4, 0, Math.PI * 2);
    ctx.fill();

    // Animated Swinging Arms
    ctx.fillStyle = skinTone;
    ctx.strokeStyle = "#1e293b";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x - r + 1, y + 2 + bob + armSwing, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x + r - 1, y + 2 + bob - armSwing, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Body
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y + bob, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#1e293b";
    ctx.lineWidth = 2;
    ctx.stroke();

    // Head
    const hy = y - r * 0.65 + bob;
    const hr = r * 0.62;
    ctx.fillStyle = skinTone;
    ctx.beginPath();
    ctx.arc(x, hy, hr, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Cartoon Hair
    if (!isDoctor && !isNurse) {
      ctx.fillStyle = hairColor;
      if (hairStyle === "short") {
        ctx.beginPath();
        ctx.arc(x, hy - 2, hr, Math.PI, Math.PI * 2);
        ctx.fill();
      } else if (hairStyle === "spiky") {
        ctx.beginPath();
        ctx.moveTo(x - hr, hy - 2);
        ctx.lineTo(x - 5, hy - hr - 6);
        ctx.lineTo(x, hy - hr - 2);
        ctx.lineTo(x + 6, hy - hr - 6);
        ctx.lineTo(x + hr, hy - 2);
        ctx.closePath();
        ctx.fill();
      } else if (hairStyle === "bun") {
        ctx.beginPath();
        ctx.arc(x, hy - hr - 3, 5, 0, Math.PI * 2);
        ctx.fill();
      } else if (hairStyle === "bob") {
        ctx.beginPath();
        ctx.arc(x, hy - 1, hr + 1, Math.PI * 0.85, Math.PI * 2.15);
        ctx.fill();
      }
    }

    // Cartoon Eyes (with natural blinking)
    if (isBlinking) {
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x - 5, hy - 1);
      ctx.lineTo(x - 2, hy - 1);
      ctx.moveTo(x + 2, hy - 1);
      ctx.lineTo(x + 5, hy - 1);
      ctx.stroke();
    } else {
      ctx.fillStyle = "#0f172a";
      ctx.beginPath();
      ctx.arc(x - 3.5, hy - 1, 1.6, 0, Math.PI * 2);
      ctx.arc(x + 3.5, hy - 1, 1.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Cartoon Mouth
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    if (mood === "happy") {
      ctx.arc(x, hy + 2.5, 3.5, 0, Math.PI);
    } else if (mood === "sick") {
      ctx.arc(x, hy + 5.5, 3, Math.PI, Math.PI * 2);
    } else {
      ctx.moveTo(x - 2.5, hy + 3.5);
      ctx.lineTo(x + 2.5, hy + 3.5);
    }
    ctx.stroke();

    // Accessories (Glasses / Hat)
    if (accessory === "glasses") {
      ctx.strokeStyle = "#1e293b";
      ctx.lineWidth = 1.2;
      ctx.strokeRect(x - 6, hy - 3, 5, 4);
      ctx.strokeRect(x + 1, hy - 3, 5, 4);
    } else if (accessory === "hat") {
      drawRoundedRect(x - 9, hy - hr - 3, 18, 6, 2, "#f59e0b", "#1e293b");
    }

    // Doctor/Nurse Hat
    if (isDoctor || isNurse) {
      drawRoundedRect(x - 10, hy - hr - 4, 20, 9, 3, isNurse ? "#fce7f3" : "#ffffff", "#1e293b");
      ctx.fillStyle = "#ef4444";
      ctx.fillRect(x - 3, hy - hr - 1, 6, 2);
      ctx.fillRect(x - 1, hy - hr - 3, 2, 6);
    }

    // Carried Medicine
    if (carrying) {
      const ill = ILLNESSES.find((i) => i.id === carrying);
      ctx.font = "16px Segoe UI, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(ill.icon, x + 16, y - 6 + bob);
      ctx.textAlign = "left";
    }

    // Unique ID Badge
    if (badgeId) {
      ctx.font = "bold 9px Segoe UI, sans-serif";
      ctx.textAlign = "center";
      const tw = Math.max(34, ctx.measureText(badgeId).width + 10);
      drawRoundedRect(x - tw / 2, y + r + 3, tw, 13, 4, "rgba(15, 23, 42, 0.8)");
      ctx.fillStyle = "#f8fafc";
      ctx.fillText(badgeId, x, y + r + 12);
      ctx.textAlign = "left";
    }
  }

  function drawPatients() {
    patients.forEach((p) => {
      // Pulsing red alert ring for HIGH urgency patients
      if (p.urgency.level === "HIGH" && p.state !== "leaving") {
        const pulse = 0.5 + 0.5 * Math.sin(time * 7);
        ctx.save();
        ctx.strokeStyle = "#ef4444";
        ctx.lineWidth = 2.5;
        ctx.globalAlpha = 0.35 + pulse * 0.55;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r + 5 + pulse * 6, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      const mood = p.state === "leaving" ? "happy" : p.state === "waiting" || p.state === "in_bed" ? "sick" : "neutral";
      drawCharacter(p.x, p.y, p.r, p.shirtColor, p.walkPhase, {
        skinTone: p.skinTone,
        hairColor: p.hairColor,
        hairStyle: p.hairStyle,
        accessory: p.accessory,
        mood,
        badgeId: `${p.name} • ${p.id}`,
        isMoving: p.isMoving,
      });

      // Urgency pill above patient
      if (p.state !== "leaving") {
        ctx.font = "bold 8px Segoe UI, sans-serif";
        ctx.textAlign = "center";
        const uLabel = p.urgency.level === "HIGH" ? "⚠ HIGH" : p.urgency.level;
        const uw = ctx.measureText(uLabel).width + 8;
        drawRoundedRect(p.x - uw / 2, p.y - 63, uw, 13, 4, p.urgency.color);
        ctx.fillStyle = p.urgency.level === "MEDIUM" ? "#0f172a" : "#ffffff";
        ctx.fillText(uLabel, p.x, p.y - 54);
        ctx.textAlign = "left";
      }

      // Thought bubble & patience bar for waiting / checking / in_bed patients
      if (p.state === "waiting" || p.state === "checking" || p.state === "in_bed") {
        // Bubble
        drawRoundedRect(p.x - 16, p.y - 48, 32, 24, 8, "#ffffff", p.illness.color);
        ctx.font = "14px Segoe UI, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(p.illness.icon, p.x, p.y - 31);
        ctx.textAlign = "left";

        // Patience / Checking / 10s Treatment bar
        if (p.state === "checking") {
          const cPct = Math.max(0, (p.checkTimer ?? 4) / 5);
          ctx.fillStyle = "#e2e8f0";
          ctx.fillRect(p.x - 16, p.y - 21, 32, 4);
          ctx.fillStyle = "#f59e0b";
          ctx.fillRect(p.x - 16, p.y - 21, 32 * (1 - cPct), 4);
        } else if (p.state === "in_bed") {
          const tPct = Math.max(0, (p.treatmentTimer ?? 10) / 10);
          ctx.fillStyle = "#e2e8f0";
          ctx.fillRect(p.x - 16, p.y - 21, 32, 4);
          ctx.fillStyle = "#0ea5e9";
          ctx.fillRect(p.x - 16, p.y - 21, 32 * (1 - tPct), 4);
        } else {
          const pct = Math.max(0, p.patience / p.maxPatience);
          ctx.fillStyle = "#e2e8f0";
          ctx.fillRect(p.x - 16, p.y - 21, 32, 4);
          ctx.fillStyle = pct > 0.5 ? "#22c55e" : pct > 0.25 ? "#f59e0b" : "#ef4444";
          ctx.fillRect(p.x - 16, p.y - 21, 32 * pct, 4);
        }
      }
    });
  }

  function drawHUD() {
    // Top bar
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(0, 0, W, 64);

    ctx.fillStyle = "#f8fafc";
    ctx.font = "bold 18px Segoe UI, sans-serif";
    ctx.fillText(`🏥 MINI HOSPITAL`, 20, 38);

    // Stats pills (Level 1 Countdown & Treatment Progress)
    ctx.font = "bold 14px Segoe UI, sans-serif";
    ctx.fillStyle = dayTimer <= 20 ? "#ef4444" : "#38bdf8";
    ctx.fillText(`LVL ${day}  ⏱ ${Math.ceil(dayTimer)}s`, 210, 38);

    ctx.fillStyle = "#4ade80";
    ctx.fillText(`🎯 ${patientsCured}/${targetPatients}`, 335, 38);

    ctx.fillStyle = "#fbbf24";
    ctx.fillText(`💰 $${coins}`, 415, 38);

    ctx.fillStyle = "#a78bfa";
    ctx.fillText(`SCORE: ${score}`, 490, 38);

    // Medical Resources HUD
    const lowRes = medicalResources <= 3;
    ctx.fillStyle = medicalResources === 0 ? "#ef4444" : lowRes ? "#facc15" : "#38bdf8";
    ctx.fillText(`🧪 ${medicalResources}/${maxResources}`, 965, 38);
    if (lowRes) {
      ctx.fillStyle = "#ef4444";
      ctx.font = "bold 11px Segoe UI, sans-serif";
      ctx.fillText("⚠ LOW", 1030, 38);
    }
    // Reputation hearts
    let hearts = "";
    for (let i = 0; i < 5; i++) {
      hearts += i < reputation ? "❤️" : "🖤";
    }
    ctx.fillText(hearts, 570, 38);

    // Doctor Status Badges (AVAILABLE / BUSY)
    const dr1Busy = Boolean(player.escorting || player.carrying);
    const dr2Busy = Boolean(aiDoctor.assignedPatient || aiDoctor.targetBed);
    ctx.font = "bold 11px Segoe UI, sans-serif";
    drawRoundedRect(710, 18, 118, 28, 6, dr1Busy ? "#7f1d1d" : "#14532d");
    ctx.fillStyle = "#f8fafc";
    ctx.fillText(`DR-1: ${dr1Busy ? "BUSY" : "AVAILABLE"}`, 718, 36);

    drawRoundedRect(836, 18, 118, 28, 6, dr2Busy ? "#7f1d1d" : "#14532d");
    ctx.fillStyle = "#f8fafc";
    ctx.fillText(`DR-2: ${dr2Busy ? "BUSY" : "AVAILABLE"}`, 844, 36);

    // Top Control Panel Switches: Lighting, Emergency Mode, Power, Restart, Sound, Volume, Pause
    drawRoundedRect(uiButtons.lightSwitch.x, uiButtons.lightSwitch.y, uiButtons.lightSwitch.w, uiButtons.lightSwitch.h, 6, lightsOn ? "#ca8a04" : "#334155");
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 10px Segoe UI, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(lightsOn ? "💡 ON" : "💡 OFF", uiButtons.lightSwitch.x + 34, uiButtons.lightSwitch.y + 20);

    drawRoundedRect(uiButtons.emergSwitch.x, uiButtons.emergSwitch.y, uiButtons.emergSwitch.w, uiButtons.emergSwitch.h, 6, emergencyMode ? "#dc2626" : "#334155");
    ctx.fillStyle = "#ffffff";
    ctx.fillText(emergencyMode ? "🚨 EMERG" : "🚨 OFF", uiButtons.emergSwitch.x + 39, uiButtons.emergSwitch.y + 20);

    drawRoundedRect(uiButtons.powerSwitch.x, uiButtons.powerSwitch.y, uiButtons.powerSwitch.w, uiButtons.powerSwitch.h, 6, powerMode === "NORMAL" ? "#0284c7" : "#b45309");
    ctx.fillStyle = "#ffffff";
    ctx.fillText(`⚡ ${powerMode}`, uiButtons.powerSwitch.x + 40, uiButtons.powerSwitch.y + 20);

    drawRoundedRect(uiButtons.restartHud.x, uiButtons.restartHud.y, uiButtons.restartHud.w, uiButtons.restartHud.h, 8, "#1e293b", "#475569");
    ctx.fillStyle = "#f8fafc";
    ctx.font = "bold 14px Segoe UI, sans-serif";
    ctx.fillText("🔄", uiButtons.restartHud.x + 17, uiButtons.restartHud.y + 23);

    drawRoundedRect(uiButtons.mute.x, uiButtons.mute.y, uiButtons.mute.w, uiButtons.mute.h, 8, "#1e293b", "#475569");
    ctx.fillText(muted ? "🔇" : "🔊", uiButtons.mute.x + 17, uiButtons.mute.y + 23);

    // Volume Slider
    const vs = uiButtons.volumeSlider;
    drawRoundedRect(vs.x, vs.y + 5, vs.w, 6, 3, "#334155");
    drawRoundedRect(vs.x, vs.y + 5, vs.w * (muted ? 0 : masterVolume), 6, 3, "#38bdf8");
    ctx.fillStyle = "#f8fafc";
    ctx.beginPath();
    ctx.arc(vs.x + vs.w * (muted ? 0 : masterVolume), vs.y + 8, 6, 0, Math.PI * 2);
    ctx.fill();

    drawRoundedRect(uiButtons.pause.x, uiButtons.pause.y, uiButtons.pause.w, uiButtons.pause.h, 8, "#1e293b", "#475569");
    ctx.fillStyle = "#f8fafc";
    ctx.fillText(state === "paused" ? "▶" : "⏸", uiButtons.pause.x + 17, uiButtons.pause.y + 23);
    ctx.textAlign = "left";

    // Bottom Upgrade Bar
    const hBtn = uiButtons.hireNurse;
    const staffMaxed = aiDoctor.speed >= 220;
    drawRoundedRect(
      hBtn.x,
      hBtn.y,
      hBtn.w,
      hBtn.h,
      8,
      staffMaxed ? "#334155" : coins >= 100 ? "#0284c7" : "#475569"
    );
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 12px Segoe UI, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(staffMaxed ? "👩‍⚕️ Staff Maxed" : "👩‍⚕️ Staff + ($100)", hBtn.x + hBtn.w / 2, hBtn.y + 23);

    const uBtn = uiButtons.upgradeSpeed;
    const maxed = player.speed >= 325;
    drawRoundedRect(
      uBtn.x,
      uBtn.y,
      uBtn.w,
      uBtn.h,
      8,
      maxed ? "#334155" : coins >= 80 ? "#059669" : "#475569"
    );
    ctx.fillStyle = "#ffffff";
    ctx.fillText(maxed ? "⚡ Max Speed" : "⚡ Speed + ($80)", uBtn.x + uBtn.w / 2, uBtn.y + 23);
    ctx.textAlign = "left";

    // Controls hint
    ctx.fillStyle = "#64748b";
    ctx.font = "12px Segoe UI, sans-serif";
    ctx.fillText("Move: WASD / Arrows / Click  •  Interact: Space or E", 24, 578);
  }

  function drawOverlays() {
    if (state === "menu") {
      ctx.fillStyle = "rgba(15, 23, 42, 0.82)";
      ctx.fillRect(0, 0, W, H);

      drawRoundedRect(W / 2 - 240, 120, 480, 340, 18, "#ffffff");
      ctx.textAlign = "center";
      ctx.fillStyle = "#0f172a";
      ctx.font = "bold 34px Segoe UI, sans-serif";
      ctx.fillText("🏥 2D Mini Hospital", W / 2, 185);

      ctx.fillStyle = "#475569";
      ctx.font = "15px Segoe UI, sans-serif";
      ctx.fillText("1. Escort waiting patients to empty beds (Space / E)", W / 2, 235);
      ctx.fillText("2. Pick up matching medicine at the Pharmacy", W / 2, 265);
      ctx.fillText("3. Deliver medicine to cure patients & earn coins!", W / 2, 295);

      const b = uiButtons.start;
      drawRoundedRect(b.x, b.y, b.w, b.h, 12, "#0284c7");
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 20px Segoe UI, sans-serif";
      ctx.fillText("Start Shift", W / 2, b.y + 34);
      ctx.textAlign = "left";
    } else if (state === "paused") {
      ctx.fillStyle = "rgba(15, 23, 42, 0.65)";
      ctx.fillRect(0, 0, W, H);
      ctx.textAlign = "center";
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 36px Segoe UI, sans-serif";
      ctx.fillText("PAUSED", W / 2, H / 2);
      ctx.font = "16px Segoe UI, sans-serif";
      ctx.fillText("Press P or click ▶ to resume", W / 2, H / 2 + 36);
      ctx.textAlign = "left";
    } else if (state === "victory") {
      ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
      ctx.fillRect(0, 0, W, H);

      drawRoundedRect(W / 2 - 210, 140, 420, 320, 18, "#ffffff");
      ctx.textAlign = "center";
      ctx.fillStyle = "#059669";
      ctx.font = "bold 32px Segoe UI, sans-serif";
      ctx.fillText(day === 1 ? "Level 1 Complete!" : "Level 2 Complete!", W / 2, 200);

      ctx.fillStyle = "#1e293b";
      ctx.font = "18px Segoe UI, sans-serif";
      ctx.fillText(`Patients Treated: ${patientsCured} / ${targetPatients}`, W / 2, 250);
      ctx.fillText(`Time Remaining: ${Math.ceil(dayTimer)}s`, W / 2, 282);
      ctx.fillText(`Final Score: ${score}`, W / 2, 314);

      if (day === 1) {
        const b1 = uiButtons.victoryReplay;
        drawRoundedRect(b1.x, b1.y, b1.w, b1.h, 12, "#475569");
        ctx.fillStyle = "#ffffff";
        ctx.font = "bold 18px Segoe UI, sans-serif";
        ctx.fillText("Play Again", b1.x + b1.w / 2, b1.y + 32);

        const b2 = uiButtons.victoryNext;
        drawRoundedRect(b2.x, b2.y, b2.w, b2.h, 12, "#0284c7");
        ctx.fillStyle = "#ffffff";
        ctx.fillText("Next Level (Lvl 2)", b2.x + b2.w / 2, b2.y + 32);
      } else {
        const b = uiButtons.restart;
        drawRoundedRect(b.x, b.y, b.w, b.h, 12, "#0284c7");
        ctx.fillStyle = "#ffffff";
        ctx.font = "bold 20px Segoe UI, sans-serif";
        ctx.fillText("Play Again", W / 2, b.y + 34);
      }
      ctx.textAlign = "left";
    } else if (state === "gameover") {
      ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
      ctx.fillRect(0, 0, W, H);

      drawRoundedRect(W / 2 - 210, 140, 420, 320, 18, "#ffffff");
      ctx.textAlign = "center";
      ctx.fillStyle = "#dc2626";
      ctx.font = "bold 32px Segoe UI, sans-serif";
      ctx.fillText("GAME OVER", W / 2, 200);

      ctx.fillStyle = "#1e293b";
      ctx.font = "18px Segoe UI, sans-serif";
      ctx.fillText(`Time's Up! Level ${day} Failed`, W / 2, 246);
      ctx.fillText(`Patients Treated: ${patientsCured} / ${targetPatients}`, W / 2, 278);
      ctx.fillText(`Final Score: ${score}`, W / 2, 310);

      const b = uiButtons.restart;
      drawRoundedRect(b.x, b.y, b.w, b.h, 12, "#059669");
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 20px Segoe UI, sans-serif";
      ctx.fillText("Restart Game", W / 2, b.y + 34);
      ctx.textAlign = "left";
    }
  }

  function drawPatientPanel() {
    const px = HOSPITAL_W;
    const pw = W - HOSPITAL_W;

    // Panel background
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(px, 64, pw, H - 64);
    ctx.strokeStyle = "#334155";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px, 64);
    ctx.lineTo(px, H);
    ctx.stroke();

    // Header
    ctx.fillStyle = "#f8fafc";
    ctx.font = "bold 13px Segoe UI, sans-serif";
    ctx.fillText("📋 PATIENT INFO", px + 14, 88);
    ctx.fillStyle = "#94a3b8";
    ctx.font = "11px Segoe UI, sans-serif";
    ctx.fillText(`Active: ${patients.length}`, px + pw - 62, 88);

    panelCards = [];
    const sorted = [...patients].sort((a, b) => b.urgency.rank - a.urgency.rank);
    const maxCards = 4;
    const cardW = pw - 20;
    const cardH = 68;

    sorted.slice(0, maxCards).forEach((p, idx) => {
      const cx = px + 10;
      const cy = 102 + idx * (cardH + 8);
      const isSelected = selectedPatientId === p.id;

      panelCards.push({ patient: p, x: cx, y: cy, w: cardW, h: cardH });

      drawRoundedRect(
        cx,
        cy,
        cardW,
        cardH,
        8,
        isSelected ? "#1e3a5f" : "#1e293b",
        isSelected ? "#38bdf8" : p.urgency.color
      );

      // Name & ID
      ctx.fillStyle = "#f8fafc";
      ctx.font = "bold 12px Segoe UI, sans-serif";
      ctx.fillText(`${p.name} (${p.id})`, cx + 10, cy + 20);

      // Urgency pill
      ctx.font = "bold 9px Segoe UI, sans-serif";
      const uText = p.urgency.level;
      const uw = ctx.measureText(uText).width + 10;
      drawRoundedRect(cx + cardW - uw - 8, cy + 8, uw, 15, 4, p.urgency.color);
      ctx.fillStyle = p.urgency.level === "MEDIUM" ? "#0f172a" : "#ffffff";
      ctx.fillText(uText, cx + cardW - uw - 3, cy + 19);

      // Illness & Status
      ctx.fillStyle = "#cbd5e1";
      ctx.font = "11px Segoe UI, sans-serif";
      ctx.fillText(`${p.illness.icon} ${p.illness.label}`, cx + 10, cy + 42);

      const statusLabel = p.state.replace("_", " ").toUpperCase();
      ctx.fillStyle = p.state === "in_bed" ? "#4ade80" : p.state === "waiting" ? "#fbbf24" : "#38bdf8";
      ctx.font = "bold 10px Segoe UI, sans-serif";
      ctx.fillText(`STATUS: ${statusLabel}`, cx + 10, cy + 60);
    });

    if (sorted.length === 0) {
      ctx.fillStyle = "#64748b";
      ctx.font = "12px Segoe UI, sans-serif";
      ctx.fillText("No patients yet...", px + 14, 130);
    }

    // Staff Selection Sections (Doctors & Nurses)
    const dr1Busy = Boolean(player.escorting || player.carrying);
    const dr2Busy = Boolean(aiDoctor.assignedPatient || aiDoctor.targetBed);
    const nr1Busy = Boolean(nurses[0].assignedPatient || nurses[0].targetBed);
    const nr2Busy = Boolean(nurses[1].assignedPatient || nurses[1].targetBed);

    ctx.fillStyle = "#94a3b8";
    ctx.font = "bold 10px Segoe UI, sans-serif";
    ctx.fillText("SELECT DOCTOR:", px + 10, H - 164);
    ctx.fillText("SELECT NURSE:", px + 10, H - 106);

    const drawStaffBtn = (btn, label, busy, selected) => {
      const bg = busy ? "#450a0a" : selected ? "#0369a1" : "#1e293b";
      const border = busy ? "#ef4444" : selected ? "#38bdf8" : "#22c55e";
      drawRoundedRect(btn.x, btn.y, btn.w, btn.h, 6, bg, border);
      ctx.textAlign = "center";
      ctx.fillStyle = "#f8fafc";
      ctx.font = "bold 10px Segoe UI, sans-serif";
      ctx.fillText(label, btn.x + btn.w / 2, btn.y + 14);
      ctx.fillStyle = busy ? "#fca5a5" : "#86efac";
      ctx.font = "bold 9px Segoe UI, sans-serif";
      ctx.fillText(busy ? "BUSY" : "AVAILABLE", btn.x + btn.w / 2, btn.y + 27);
      ctx.textAlign = "left";
    };

    drawStaffBtn(uiButtons.doc1Btn, "Doctor 1", dr1Busy, selectedDoctorId === "DR-1");
    drawStaffBtn(uiButtons.doc2Btn, "Doctor 2", dr2Busy, selectedDoctorId === "DR-2");
    drawStaffBtn(uiButtons.nurse1Btn, "Nurse 1", nr1Busy, selectedNurseId === "NR-1");
    drawStaffBtn(uiButtons.nurse2Btn, "Nurse 2", nr2Busy, selectedNurseId === "NR-2");

    // ASSIGN Button at bottom of Patient Info Panel
    const ab = uiButtons.assignDoctor;
    const selPatient = patients.find((p) => p.id === selectedPatientId && p.state !== "leaving");
    const canAssign = Boolean(selPatient && (selectedDoctorId || selectedNurseId));
    drawRoundedRect(ab.x, ab.y, ab.w, ab.h, 8, canAssign ? "#0284c7" : "#334155");
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 12px Segoe UI, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(
      !selPatient ? "Select a Patient" : !selectedDoctorId && !selectedNurseId ? "Select Doctor / Nurse" : `ASSIGN TO ${selPatient.name.toUpperCase()}`,
      ab.x + ab.w / 2,
      ab.y + 22
    );
    ctx.textAlign = "left";
  }

  function render() {
    drawHospitalFloor();
    drawFurniture();
    drawPatients();

    // Two Nurses (NR-1, NR-2)
    nurses.forEach((n) => {
      drawCharacter(n.x, n.y, n.r, n.shirtColor, n.walkPhase, {
        isNurse: true,
        carrying: n.carrying,
        badgeId: n.id,
        isMoving: n.isMoving,
      });
    });

    // Doctor 2 (AI Doctor)
    drawCharacter(aiDoctor.x, aiDoctor.y, aiDoctor.r, "#e0f2fe", aiDoctor.walkPhase, {
      isDoctor: true,
      carrying: aiDoctor.carrying,
      skinTone: aiDoctor.skinTone,
      badgeId: aiDoctor.id,
      isMoving: aiDoctor.isMoving,
    });

    // Doctor 1 (Player)
    drawCharacter(player.x, player.y, player.r, "#ffffff", player.walkPhase, {
      isDoctor: true,
      carrying: player.carrying,
      badgeId: player.id,
      isMoving: player.isMoving,
    });

    // Particles
    particles.forEach((pt) => {
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1;

    // Floating Texts
    floatingTexts.forEach((ft) => {
      ctx.globalAlpha = Math.max(0, ft.life / ft.maxLife);
      ctx.fillStyle = ft.color;
      ctx.font = "bold 14px Segoe UI, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.textAlign = "left";
    });
    ctx.globalAlpha = 1;

    // Hover Patient Info Card
    const hovered = patients.find((p) => dist(mouseX, mouseY, p.x, p.y) < 26);
    if (hovered) {
      const cw = 175;
      const ch = 84;
      const cx = Math.min(W - cw - 12, Math.max(12, hovered.x - cw / 2));
      const cy = Math.max(74, hovered.y - 130);
      drawRoundedRect(cx, cy, cw, ch, 10, "rgba(15, 23, 42, 0.92)", hovered.illness.color);
      ctx.fillStyle = "#f8fafc";
      ctx.font = "bold 12px Segoe UI, sans-serif";
      ctx.fillText(`${hovered.name} (${hovered.id})`, cx + 10, cy + 20);
      ctx.fillStyle = hovered.urgency.color;
      ctx.font = "bold 10px Segoe UI, sans-serif";
      ctx.fillText(hovered.urgency.level, cx + cw - 48, cy + 20);
      ctx.fillStyle = "#cbd5e1";
      ctx.font = "11px Segoe UI, sans-serif";
      ctx.fillText(`Age: ${hovered.age}  •  ${hovered.illness.icon} ${hovered.illness.label}`, cx + 10, cy + 40);
      ctx.fillStyle = "#38bdf8";
      ctx.fillText(`Status: ${hovered.state.replace("_", " ").toUpperCase()}`, cx + 10, cy + 58);
      ctx.fillStyle = "#94a3b8";
      ctx.fillText(`Needs: ${hovered.illness.medName}`, cx + 10, cy + 74);
    }

    drawPatientPanel();

    // Lighting & Power Mode Overlay
    if (!lightsOn || powerMode === "LOW") {
      ctx.fillStyle = !lightsOn ? "rgba(15, 23, 42, 0.45)" : "rgba(15, 23, 42, 0.2)";
      ctx.fillRect(0, 64, HOSPITAL_W, H - 64);
    }

    // Emergency Mode Visible Alert
    if (emergencyMode) {
      const pulse = 0.4 + 0.6 * Math.abs(Math.sin(time * 5));
      ctx.strokeStyle = `rgba(239, 68, 68, ${pulse})`;
      ctx.lineWidth = 6;
      ctx.strokeRect(3, 67, HOSPITAL_W - 6, H - 70);
      drawRoundedRect(HOSPITAL_W / 2 - 125, 74, 250, 26, 6, "rgba(220, 38, 38, 0.92)");
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 12px Segoe UI, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("🚨 EMERGENCY MODE ACTIVE 🚨", HOSPITAL_W / 2, 91);
      ctx.textAlign = "left";
    }

    drawHUD();
    drawOverlays();
  }

  // --- Input Handling ---
  window.addEventListener("keydown", (e) => {
    keys[e.code] = true;
    if (e.code === "Space" || e.code === "KeyE") {
      e.preventDefault();
      if (state === "menu") {
        resetGame();
        state = "playing";
        sfxClick();
      } else if (state === "playing") {
        interact();
      }
    }
    if (e.code === "KeyP" && (state === "playing" || state === "paused")) {
      state = state === "playing" ? "paused" : "playing";
    }
  });

  window.addEventListener("keyup", (e) => {
    keys[e.code] = false;
  });

  function inRect(mx, my, r) {
    return mx >= r.x && mx <= r.x + r.w && my >= r.y && my <= r.y + r.h;
  }

  canvas.addEventListener("mousemove", (e) => {
    const rect = canvas.getBoundingClientRect();
    mouseX = ((e.clientX - rect.left) / rect.width) * W;
    mouseY = ((e.clientY - rect.top) / rect.height) * H;
  });

  canvas.addEventListener("click", (e) => {
    const rect = canvas.getBoundingClientRect();
    const mx = ((e.clientX - rect.left) / rect.width) * W;
    const my = ((e.clientY - rect.top) / rect.height) * H;

    if (inRect(mx, my, uiButtons.mute)) {
      muted = !muted;
      return;
    }

    if (inRect(mx, my, uiButtons.volumeSlider)) {
      masterVolume = Math.max(0, Math.min(1, (mx - uiButtons.volumeSlider.x) / uiButtons.volumeSlider.w));
      muted = masterVolume === 0;
      sfxClick();
      return;
    }

    if (inRect(mx, my, uiButtons.restartHud)) {
      resetGame(1);
      state = "playing";
      sfxClick();
      return;
    }

    if (inRect(mx, my, uiButtons.lightSwitch)) {
      lightsOn = !lightsOn;
      sfxClick();
      return;
    }

    if (inRect(mx, my, uiButtons.emergSwitch)) {
      emergencyMode = !emergencyMode;
      if (emergencyMode) sfxWarn();
      else sfxClick();
      return;
    }

    if (inRect(mx, my, uiButtons.powerSwitch)) {
      powerMode = powerMode === "NORMAL" ? "LOW" : "NORMAL";
      sfxClick();
      return;
    }

    if (state === "menu" && inRect(mx, my, uiButtons.start)) {
      resetGame();
      state = "playing";
      sfxClick();
      return;
    }

    if (state === "victory") {
      if (day === 1 && inRect(mx, my, uiButtons.victoryReplay)) {
        resetGame(1);
        state = "playing";
        sfxClick();
        return;
      }
      if (day === 1 && inRect(mx, my, uiButtons.victoryNext)) {
        resetGame(2);
        state = "playing";
        sfxClick();
        return;
      }
      if (day !== 1 && inRect(mx, my, uiButtons.restart)) {
        resetGame(1);
        state = "playing";
        sfxClick();
        return;
      }
    }

    if (state === "gameover" && inRect(mx, my, uiButtons.restart)) {
      resetGame(1);
      state = "playing";
      sfxClick();
      return;
    }

    if ((state === "playing" || state === "paused") && inRect(mx, my, uiButtons.pause)) {
      state = state === "playing" ? "paused" : "playing";
      sfxClick();
      return;
    }

    if (state !== "playing") return;

    // Upgrade buttons
    if (inRect(mx, my, uiButtons.hireNurse)) {
      if (aiDoctor.speed < 220 && coins >= 100) {
        coins -= 100;
        aiDoctor.speed += 25;
        nurses.forEach((n) => (n.speed += 25));
        sfxCure();
        addFloatingText(aiDoctor.x, aiDoctor.y - 24, "Staff Speed +!", "#0284c7");
      } else {
        sfxWarn();
      }
      return;
    }

    if (inRect(mx, my, uiButtons.upgradeSpeed)) {
      if (player.speed < 325 && coins >= 80) {
        coins -= 80;
        player.speed += 25;
        sfxPickup();
        addFloatingText(player.x, player.y - 24, "Speed Upgraded!", "#059669");
      } else {
        sfxWarn();
      }
      return;
    }

    // Staff Selection Buttons in Patient Info Panel
    const dr1Busy = Boolean(player.escorting || player.carrying);
    const dr2Busy = Boolean(aiDoctor.assignedPatient || aiDoctor.targetBed);
    const nr1Busy = Boolean(nurses[0].assignedPatient || nurses[0].targetBed);
    const nr2Busy = Boolean(nurses[1].assignedPatient || nurses[1].targetBed);

    if (inRect(mx, my, uiButtons.doc1Btn)) {
      if (dr1Busy) { sfxWarn(); return; }
      selectedDoctorId = selectedDoctorId === "DR-1" ? null : "DR-1";
      sfxClick();
      return;
    }
    if (inRect(mx, my, uiButtons.doc2Btn)) {
      if (dr2Busy) { sfxWarn(); return; }
      selectedDoctorId = selectedDoctorId === "DR-2" ? null : "DR-2";
      sfxClick();
      return;
    }
    if (inRect(mx, my, uiButtons.nurse1Btn)) {
      if (nr1Busy) { sfxWarn(); return; }
      selectedNurseId = selectedNurseId === "NR-1" ? null : "NR-1";
      sfxClick();
      return;
    }
    if (inRect(mx, my, uiButtons.nurse2Btn)) {
      if (nr2Busy) { sfxWarn(); return; }
      selectedNurseId = selectedNurseId === "NR-2" ? null : "NR-2";
      sfxClick();
      return;
    }

    // ASSIGN button in Patient Info Panel
    if (inRect(mx, my, uiButtons.assignDoctor)) {
      const selPatient = patients.find((p) => p.id === selectedPatientId && p.state !== "leaving");
      if (!selPatient) {
        addFloatingText(HOSPITAL_W / 2, 100, "Select a patient first!", "#eab308");
        sfxWarn();
        return;
      }
      if (!selectedDoctorId && !selectedNurseId) {
        addFloatingText(HOSPITAL_W / 2, 100, "Select an available Doctor or Nurse!", "#eab308");
        sfxWarn();
        return;
      }
      if (selectedDoctorId === "DR-2" && !dr2Busy) {
        aiDoctor.assignedPatient = selPatient;
      } else if (selectedDoctorId === "DR-1" && !dr1Busy) {
        player.targetX = selPatient.x;
        player.targetY = selPatient.y;
      }
      if (selectedNurseId === "NR-1" && !nr1Busy) {
        nurses[0].assignedPatient = selPatient;
      } else if (selectedNurseId === "NR-2" && !nr2Busy) {
        nurses[1].assignedPatient = selPatient;
      }
      // Move assigned patient to their urgency-matched room (HIGH -> Emergency, LOW/MEDIUM -> Normal)
      if (selPatient.state === "waiting") {
        const targetBed = findBedForPatient(selPatient);
        if (targetBed) {
          targetBed.patient = selPatient;
          selPatient.bed = targetBed;
          selPatient.state = "walking_to_bed";
          selPatient.patience = selPatient.maxPatience;
        } else {
          addFloatingText(selPatient.x, selPatient.y - 28, "No matching room bed free!", "#ef4444");
        }
      }
      selectedDoctorId = null;
      selectedNurseId = null;
      sfxPickup();
      addFloatingText(selPatient.x, selPatient.y - 28, `Assigned & Checking!`, "#38bdf8");
      return;
    }

    // Click on a card in the right-side Patient Information Panel
    const clickedCard = panelCards.find((c) => inRect(mx, my, c));
    if (clickedCard) {
      const p = clickedCard.patient;
      selectedPatientId = p.id;
      if (p.state === "waiting" && dist(player.x, player.y, p.x, p.y) < 68 && !player.escorting) {
        interact();
      } else {
        player.targetX = p.x;
        player.targetY = p.y;
        addFloatingText(p.x, p.y - 26, `Selected ${p.name}`, "#38bdf8");
      }
      sfxClick();
      return;
    }

    // Click on a waiting patient to select & walk to / escort them
    const clickedPatient = patients.find((p) => p.state === "waiting" && dist(mx, my, p.x, p.y) < 24);
    if (clickedPatient) {
      if (dist(player.x, player.y, clickedPatient.x, clickedPatient.y) < 68 && !player.escorting) {
        interact();
      } else {
        player.targetX = clickedPatient.x;
        player.targetY = clickedPatient.y;
        addFloatingText(clickedPatient.x, clickedPatient.y - 26, `Selected ${clickedPatient.name}`, "#0284c7");
      }
      return;
    }

    // Click-to-move or interact if clicking near player
    if (dist(mx, my, player.x, player.y) < 40) {
      interact();
    } else {
      player.targetX = mx;
      player.targetY = my;
    }
  });

  // --- Main Loop ---
  let lastTime = performance.now();
  function loop(now) {
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;
    update(dt);
    render();
    requestAnimationFrame(loop);
  }

  requestAnimationFrame(loop);
})();
