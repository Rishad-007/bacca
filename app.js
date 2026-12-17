/* ==========================================================
   SCIENCE PUZZLE LAB - APP LOGIC
   Handles: navigation, drag-and-drop (mouse/touch/keyboard),
   scoring, hints, feedback, and win modal.
   All game content comes from data.js (GAME_DATA).
   ========================================================== */

(function () {
  "use strict";

  // -------------------- STATE --------------------
  // Tracks the currently active screen and per-game progress.
  let currentScreen = "home";
  let activeGame = null; // which game is currently being played

  // Per-game state: score, total, placed count, etc.
  const gameState = {
    cell: { score: 0, total: 0, placed: 0 },
    matter: { score: 0, total: 0, placed: 0 },
    foodChain: { score: 0, total: 0, placed: 0 },
    planets: { score: 0, total: 0, placed: 0 }
  };

  // Drag state (shared by pointer-based dragging)
  let drag = {
    piece: null,       // the DOM element being dragged
    ghost: null,       // the floating clone following the pointer
    originParent: null,// where to return the piece if drop fails
    offsetX: 0,
    offsetY: 0,
    pointerId: null
  };

  // Clean up any stuck drag (safety)
  function cleanupDrag() {
    if (drag.ghost) { drag.ghost.remove(); drag.ghost = null; }
    if (drag.piece) {
      drag.piece.classList.remove("dragging");
      drag.piece.removeEventListener("pointermove", onPointerMove);
      drag.piece.removeEventListener("pointerup", onPointerUp);
      drag.piece.removeEventListener("pointercancel", onPointerUp);
      drag.piece.removeEventListener("lostpointercapture", onPointerUp);
    }
    clearDragOver();
    drag.piece = null;
    drag.pointerId = null;
    drag.originParent = null;
  }

  // Keyboard "pick up" state
  let keyboardPicked = null; // { piece, originParent, gameKey }

  // -------------------- UTILITIES --------------------

  // Shuffle an array (Fisher-Yates) so pieces appear in random order
  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function $(id) { return document.getElementById(id); }

  // Show a feedback message in a game's feedback area
  function showFeedback(gameKey, message, type) {
    const el = $(gameKey + "-feedback");
    if (!el) return;
    el.className = "feedback-area " + (type === "success" ? "feedback-success" : type === "error" ? "feedback-error" : "feedback-info");
    el.textContent = message;
  }

  function clearFeedback(gameKey) {
    const el = $(gameKey + "-feedback");
    if (!el) return;
    el.className = "feedback-area";
    el.textContent = "";
  }

  function showHint(gameKey, message) {
    const el = $(gameKey + "-hint");
    if (el) el.textContent = message;
  }

  function clearHint(gameKey) {
    const el = $(gameKey + "-hint");
    if (el) el.textContent = "";
  }

  // Update the score display for a game
  function updateScore(gameKey) {
    const s = $(gameKey + "-score");
    const t = $(gameKey + "-total");
    if (s) s.textContent = gameState[gameKey].score;
    if (t) t.textContent = gameState[gameKey].total;
  }

  // Animate correct/wrong feedback
  function animateCorrect(el) {
    if (!el) return;
    el.classList.remove("pop-correct");
    void el.offsetWidth;
    el.classList.add("pop-correct");
  }

  function animateWrong(el) {
    if (!el) return;
    el.classList.remove("shake");
    void el.offsetWidth;
    el.classList.add("shake");
  }

  // -------------------- NAVIGATION --------------------

  function showScreen(name) {
    // Hide all screens
    document.querySelectorAll(".screen").forEach(function (s) {
      s.classList.remove("active");
      s.hidden = true;
    });
    // Show the requested one
    const target = $("screen-" + name);
    if (target) {
      target.classList.add("active");
      target.hidden = false;
      currentScreen = name;
      window.scrollTo({ top: 0, behavior: "smooth" });
      // Move focus to the main heading for accessibility
      const heading = target.querySelector("h1, h2");
      if (heading) {
        heading.setAttribute("tabindex", "-1");
        heading.focus({ preventScroll: true });
      }
    }
  }

  function goHome() {
    activeGame = null;
    cancelKeyboardPickUp();
    showScreen("home");
  }

  // Wire up all buttons with data-goto
  function setupNavigation() {
    document.addEventListener("click", function (e) {
      const btn = e.target.closest("[data-goto]");
      if (!btn) return;
      const dest = btn.getAttribute("data-goto");
      if (dest === "home") {
        goHome();
      } else {
        startGame(dest);
      }
    });
  }

  // -------------------- DRAG AND DROP (Pointer Events) --------------------
  // Uses Pointer Events so it works with mouse, touch, and pen.

  function makeDraggable(piece) {
    piece.addEventListener("pointerdown", onPointerDown);
    // Keyboard support
    piece.addEventListener("keydown", onPieceKeyDown);
  }

  function onPointerDown(e) {
    // Only primary button for mouse
    if (e.button !== 0) return;
    const piece = e.currentTarget;
    if (piece.classList.contains("placed")) return; // already solved

    // Cancel any keyboard pick-up in progress
    cancelKeyboardPickUp();
    // Safety: if a previous drag got stuck, clean it up
    if (drag.piece) cleanupDrag();

    e.preventDefault();
    try { piece.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }

    drag.piece = piece;
    drag.pointerId = e.pointerId;
    drag.originParent = piece.parentElement;

    const rect = piece.getBoundingClientRect();
    drag.offsetX = e.clientX - rect.left;
    drag.offsetY = e.clientY - rect.top;

    // Create a floating ghost clone
    const ghost = piece.cloneNode(true);
    ghost.classList.add("drag-ghost");
    ghost.classList.remove("dragging", "keyboard-selected");
    ghost.style.width = rect.width + "px";
    ghost.style.left = rect.left + "px";
    ghost.style.top = rect.top + "px";
    document.body.appendChild(ghost);
    drag.ghost = ghost;

    piece.classList.add("dragging");

    piece.addEventListener("pointermove", onPointerMove);
    piece.addEventListener("pointerup", onPointerUp);
    piece.addEventListener("pointercancel", onPointerUp);
    piece.addEventListener("lostpointercapture", onPointerUp);
  }

  function onPointerMove(e) {
    if (!drag.piece || e.pointerId !== drag.pointerId) return;
    if (e.cancelable) e.preventDefault();
    moveGhost(e.clientX, e.clientY);
    highlightDropZoneUnderPointer(e.clientX, e.clientY);
  }

  function moveGhost(clientX, clientY) {
    if (!drag.ghost) return;
    drag.ghost.style.left = (clientX - drag.offsetX) + "px";
    drag.ghost.style.top = (clientY - drag.offsetY) + "px";
  }

  function getDropZoneUnderPointer(clientX, clientY) {
    // Temporarily hide ghost so elementFromPoint sees what's under it
    if (drag.ghost) drag.ghost.style.display = "none";
    const el = document.elementFromPoint(clientX, clientY);
    if (drag.ghost) drag.ghost.style.display = "";
    if (!el) return null;
    return el.closest(".drop-zone");
  }

  function clearDragOver() {
    document.querySelectorAll(".drop-zone.drag-over").forEach(function (z) {
      z.classList.remove("drag-over");
    });
  }

  function highlightDropZoneUnderPointer(clientX, clientY) {
    clearDragOver();
    const zone = getDropZoneUnderPointer(clientX, clientY);
    if (zone && !zone.classList.contains("correct") && !zone.classList.contains("filled-lock")) {
      // Only highlight zones that belong to the active game
      if (drag.piece && zone.dataset.game === drag.piece.dataset.game) {
        zone.classList.add("drag-over");
      }
    }
  }

  function onPointerUp(e) {
    if (!drag.piece) return;
    if (drag.pointerId !== null && e.pointerId !== drag.pointerId) return;
    const piece = drag.piece;
    const gameKey = piece.dataset.game;
    const zone = (typeof e.clientX === "number") ? getDropZoneUnderPointer(e.clientX, e.clientY) : null;

    // Clean up listeners
    piece.removeEventListener("pointermove", onPointerMove);
    piece.removeEventListener("pointerup", onPointerUp);
    piece.removeEventListener("pointercancel", onPointerUp);
    piece.removeEventListener("lostpointercapture", onPointerUp);
    piece.classList.remove("dragging");

    // Remove ghost
    if (drag.ghost) {
      drag.ghost.remove();
      drag.ghost = null;
    }
    clearDragOver();

    drag.piece = null;
    drag.pointerId = null;

    // Try to drop
    if (zone && zone.dataset.game === gameKey && !zone.classList.contains("correct") && !zone.classList.contains("filled-lock")) {
      attemptDrop(piece, zone, gameKey);
    }
  }

  // -------------------- KEYBOARD DRAG-AND-DROP --------------------
  // Accessible alternative: Tab to a piece, Enter/Space to pick up,
  // Tab to a drop zone, Enter/Space to drop. Escape cancels.

  function onPieceKeyDown(e) {
    if (e.key !== "Enter" && e.key !== " ") return;
    const piece = e.currentTarget;
    if (piece.classList.contains("placed")) return;
    e.preventDefault();

    const gameKey = piece.dataset.game;

    // If this piece is already picked up, cancel
    if (keyboardPicked && keyboardPicked.piece === piece) {
      cancelKeyboardPickUp();
      showFeedback(gameKey, "বাছাই বাতিল করা হয়েছে।", "info");
      return;
    }

    // Pick up this piece
    cancelKeyboardPickUp();
    keyboardPicked = {
      piece: piece,
      originParent: piece.parentElement,
      gameKey: gameKey
    };
    piece.classList.add("keyboard-selected");
    piece.setAttribute("aria-grabbed", "true");
    showFeedback(gameKey, "তুমি " + piece.dataset.label + " বেছে নিয়েছো। এখন Tab চেপে একটি জায়গায় যাও এবং Enter চাপো।", "info");

    // Move focus to the first available drop zone in this game
    const firstZone = findFirstOpenZone(gameKey);
    if (firstZone) firstZone.focus();
  }

  function onZoneKeyDown(e) {
    if (e.key !== "Enter" && e.key !== " ") return;
    const zone = e.currentTarget;
    if (!keyboardPicked) return;
    if (zone.dataset.game !== keyboardPicked.gameKey) return;
    if (zone.classList.contains("correct") || zone.classList.contains("filled-lock")) return;
    e.preventDefault();
    const piece = keyboardPicked.piece;
    const gameKey = keyboardPicked.gameKey;
    cancelKeyboardPickUp(false); // don't announce cancel
    attemptDrop(piece, zone, gameKey);
  }

  function cancelKeyboardPickUp(announce) {
    if (!keyboardPicked) return;
    const piece = keyboardPicked.piece;
    piece.classList.remove("keyboard-selected");
    piece.setAttribute("aria-grabbed", "false");
    if (announce) {
      showFeedback(keyboardPicked.gameKey, "বাছাই বাতিল করা হয়েছে।", "info");
    }
    const gameKey = keyboardPicked.gameKey;
    keyboardPicked = null;
    // return focus to piece if it still exists
    if (piece.isConnected) piece.focus();
    return gameKey;
  }

  function findFirstOpenZone(gameKey) {
    const zones = document.querySelectorAll('.drop-zone[data-game="' + gameKey + '"]');
    for (let i = 0; i < zones.length; i++) {
      if (!zones[i].classList.contains("correct") && !zones[i].classList.contains("filled-lock")) {
        return zones[i];
      }
    }
    return null;
  }

  // Global Escape to cancel keyboard pickup
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && keyboardPicked) {
      cancelKeyboardPickUp(true);
    }
  });

  // -------------------- CORE DROP LOGIC --------------------

  function attemptDrop(piece, zone, gameKey) {
    const pieceId = piece.dataset.id;
    const expected = zone.dataset.accept; // what this zone accepts
    const state = gameState[gameKey];

    // Check correctness:
    // - For "matter", a piece can belong to a category (piece.dataset.answer holds category).
    // - For other games, the piece id must match the zone's expected id.
    const isCorrect = (piece.dataset.answer)
      ? (piece.dataset.answer === expected)
      : (pieceId === expected);

    if (isCorrect) {
      // Place the piece into the zone
      zone.appendChild(piece);
      piece.classList.add("placed");
      piece.classList.remove("keyboard-selected");
      piece.setAttribute("aria-grabbed", "false");
      piece.setAttribute("draggable", "false");
      piece.tabIndex = -1; // no longer needs to be in tab order

      zone.classList.remove("drag-over");

      const isSingle = zone.dataset.single === "true";
      if (isSingle) {
        // Mark single-slot zones as solved/locked
        zone.classList.add("correct", "filled-lock");
        const label = zone.querySelector(".zone-label");
        if (label) label.style.display = "none";
      } else {
        // Multi-item bins (matter): hide prompt, keep bin available
        const label = zone.querySelector(".zone-label");
        if (label) label.style.display = "none";
      }

      // Update score
      state.score += 1;
      state.placed += 1;
      updateScore(gameKey);

      // Feedback + explanation
      const explanation = piece.dataset.explanation || "দারুণ কাজ!";
      showFeedback(gameKey, "সঠিক! ✅ " + explanation, "success");
      animateCorrect(zone);
      animateCorrect(piece);

      // Clear hint when they make progress
      clearHint(gameKey);

      // Check for completion
      if (state.placed >= state.total) {
        onGameComplete(gameKey);
      } else {
        // Move focus to next available piece for keyboard users
        focusNextPiece(gameKey);
      }
    } else {
      // Wrong answer
      showFeedback(gameKey, "আবার চেষ্টা করো! ❌ এটা সঠিক জায়গা নয়।", "error");
      animateWrong(zone);
      animateWrong(piece);
      // Return focus to the piece so keyboard users can try again
      piece.focus();
    }
  }

  function focusNextPiece(gameKey) {
    const bank = getBank(gameKey);
    if (!bank) return;
    const next = bank.querySelector(".piece:not(.placed)");
    if (next) {
      next.focus();
    } else {
      // no pieces left in bank; focus first open zone
      const z = findFirstOpenZone(gameKey);
      if (z) z.focus();
    }
  }

  function getBank(gameKey) {
    return $(gameKey + "-pieces");
  }

  // -------------------- COMPLETION / WIN MODAL --------------------

  function onGameComplete(gameKey) {
    const state = gameState[gameKey];
    // Small delay so the student sees the last "Correct!" message
    setTimeout(function () {
      showWinModal(gameKey, state.score, state.total);
    }, 700);
  }

  function showWinModal(gameKey, score, total) {
    const modal = $("win-modal");
    const gameTitle = (GAME_DATA[gameKey] && GAME_DATA[gameKey].title) ? GAME_DATA[gameKey].title : gameKey;
    $("win-message").textContent = "তুমি \"" + gameTitle + "\" শেষ করেছো!";
    $("win-score").textContent = "তোমার স্কোর: " + total + " এর মধ্যে " + score;

    // Store which game to replay
    modal.dataset.game = gameKey;

    modal.classList.add("show");
    modal.setAttribute("aria-hidden", "false");

    // Focus the primary action
    $("win-play-again").focus();

    // Trap focus inside modal (simple)
    trapFocus(modal);
    launchConfetti();
  }

  // Simple confetti celebration (no external libraries)
  function launchConfetti() {
    const container = document.querySelector(".modal-card");
    if (!container) return;
    // remove old confetti
    container.querySelectorAll(".confetti-piece").forEach(function(c){ c.remove(); });
    const colors = ["#f59e0b","#ef4444","#22c55e","#3b82f6","#a855f7","#ec4899","#fde047"];
    for (let i = 0; i < 24; i++) {
      const p = document.createElement("span");
      p.className = "confetti-piece";
      p.setAttribute("aria-hidden", "true");
      p.style.left = (10 + Math.random() * 80) + "%";
      p.style.background = colors[i % colors.length];
      p.style.animationDelay = (Math.random() * 0.4) + "s";
      p.style.animationDuration = (1.2 + Math.random() * 0.8) + "s";
      container.appendChild(p);
    }
  }

  function hideWinModal() {
    const modal = $("win-modal");
    modal.classList.remove("show");
    modal.setAttribute("aria-hidden", "true");
    releaseFocusTrap();
  }

  // Simple focus trap for the modal
  let focusTrapHandler = null;
  function trapFocus(container) {
    releaseFocusTrap();
    focusTrapHandler = function (e) {
      if (e.key !== "Tab") return;
      const focusable = container.querySelectorAll('button, [href], [tabindex]:not([tabindex="-1"])');
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault(); last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault(); first.focus();
      }
    };
    document.addEventListener("keydown", focusTrapHandler);
  }
  function releaseFocusTrap() {
    if (focusTrapHandler) {
      document.removeEventListener("keydown", focusTrapHandler);
      focusTrapHandler = null;
    }
  }

  function setupModal() {
    $("win-play-again").addEventListener("click", function () {
      const gameKey = $("win-modal").dataset.game;
      hideWinModal();
      if (gameKey) startGame(gameKey);
    });
    $("win-back-menu").addEventListener("click", function () {
      hideWinModal();
      goHome();
    });
    // Close modal on overlay click (outside card)
    $("win-modal").addEventListener("click", function (e) {
      if (e.target === $("win-modal")) {
        hideWinModal();
        goHome();
      }
    });
    // Escape closes modal
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && $("win-modal").classList.contains("show")) {
        hideWinModal();
        const gameKey = $("win-modal").dataset.game;
        const heading = $( "screen-" + gameKey) ? $("screen-" + gameKey).querySelector("h2") : null;
        if (heading) { heading.setAttribute("tabindex", "-1"); heading.focus(); }
      }
    });
  }

  // -------------------- GAME BUILDERS --------------------

  function startGame(gameKey) {
    activeGame = gameKey;
    resetGame(gameKey);
    showScreen(gameKey);
  }

  function resetGame(gameKey) {
    cancelKeyboardPickUp();
    clearFeedback(gameKey);
    clearHint(gameKey);
    const state = gameState[gameKey];
    state.score = 0;
    state.placed = 0;

    if (gameKey === "cell") buildCellGame();
    else if (gameKey === "matter") buildMatterGame();
    else if (gameKey === "foodChain") buildSequenceGame("foodChain");
    else if (gameKey === "planets") buildSequenceGame("planets");

    updateScore(gameKey);
  }

  // ---- Game 1: Label the Cell ----
  function buildCellGame() {
    const data = GAME_DATA.cell;
    const piecesBank = $("cell-pieces");
    const targetsLayer = $("cell-targets");
    piecesBank.innerHTML = "";
    targetsLayer.innerHTML = "";
    $("cell-instruction").textContent = data.instruction;

    gameState.cell.total = data.labels.length;
    gameState.cell.score = 0;
    gameState.cell.placed = 0;

    // Build drop targets on the diagram
    data.targets.forEach(function (t) {
      const zone = document.createElement("div");
      zone.className = "drop-zone cell-target";
      zone.dataset.game = "cell";
      zone.dataset.accept = t.id;
      zone.dataset.single = "true";
      zone.style.left = t.x + "%";
      zone.style.top = t.y + "%";
      zone.setAttribute("role", "button");
      zone.setAttribute("tabindex", "0");
      zone.setAttribute("aria-label", "এখানে বসাও: " + t.label);
      zone.setAttribute("aria-dropeffect", "move");
      zone.innerHTML = '<span class="target-dot" aria-hidden="true"></span><span class="zone-label">? ' + t.label + '</span>';
      zone.addEventListener("keydown", onZoneKeyDown);
      targetsLayer.appendChild(zone);
    });

    // Build draggable label pieces (shuffled)
    shuffle(data.labels).forEach(function (item) {
      // Find the matching target to get its explanation
      const target = data.targets.find(function (t) { return t.id === item.id; });
      const piece = createPiece({
        id: item.id,
        label: item.text,
        emoji: "🏷️",
        explanation: target ? target.explanation : "সঠিক!",
        gameKey: "cell"
      });
      piecesBank.appendChild(piece);
    });
  }

  // ---- Game 2: Solid, Liquid or Gas ----
  function buildMatterGame() {
    const data = GAME_DATA.matter;
    const binsWrap = $("matter-bins");
    const piecesBank = $("matter-pieces");
    binsWrap.innerHTML = "";
    piecesBank.innerHTML = "";
    $("matter-instruction").textContent = data.instruction;

    gameState.matter.total = data.items.length;
    gameState.matter.score = 0;
    gameState.matter.placed = 0;

    // Build category bins
    data.categories.forEach(function (cat) {
      const bin = document.createElement("div");
      bin.className = "matter-bin bin-" + cat.id;

      const header = document.createElement("div");
      header.className = "matter-bin-header";
      header.innerHTML = '<span class="bin-emoji" aria-hidden="true">' + cat.emoji + '</span>' + cat.label;

      const zone = document.createElement("div");
      zone.className = "drop-zone";
      zone.dataset.game = "matter";
      zone.dataset.accept = cat.id;
      zone.dataset.single = "false"; // multiple items allowed
      zone.setAttribute("role", "button");
      zone.setAttribute("tabindex", "0");
      zone.setAttribute("aria-label", cat.label + " এর জন্য এখানে রাখো");
      zone.setAttribute("aria-dropeffect", "move");
      zone.innerHTML = '<span class="zone-label">' + cat.label + ' এখানে রাখো</span>';
      zone.addEventListener("keydown", onZoneKeyDown);

      bin.appendChild(header);
      bin.appendChild(zone);
      binsWrap.appendChild(bin);
    });

    // Build draggable items (shuffled)
    shuffle(data.items).forEach(function (item) {
      const piece = createPiece({
        id: item.id,
        label: item.text,
        emoji: item.emoji,
        explanation: item.explanation,
        gameKey: "matter",
        acceptValue: item.category // used for checking
      });
      // For matter, the piece's "correct answer" is its category.
      piece.dataset.answer = item.category;
      piecesBank.appendChild(piece);
    });
  }

  // ---- Games 3 & 4: Sequence (Food Chain / Planets) ----
  function buildSequenceGame(gameKey) {
    const data = GAME_DATA[gameKey];
    const slotsWrap = $(gameKey + "-slots");
    const piecesBank = $(gameKey + "-pieces");
    slotsWrap.innerHTML = "";
    piecesBank.innerHTML = "";
    $(gameKey + "-instruction").textContent = data.instruction;

    gameState[gameKey].total = data.order.length;
    gameState[gameKey].score = 0;
    gameState[gameKey].placed = 0;

    if (gameKey === "planets") {
      // Circular solar system layout
      const total = data.order.length;
      const radius = 29; // percent from center (keep slots inside container)
      data.order.forEach(function (item, index) {
        const angle = (-90 + index * (360 / total)) * (Math.PI / 180);
        const x = 50 + radius * Math.cos(angle);
        const y = 50 + radius * Math.sin(angle);

        const slot = document.createElement("div");
        slot.className = "planet-slot";
        slot.style.left = x + "%";
        slot.style.top = y + "%";
        slot.setAttribute("role", "listitem");

        const num = document.createElement("div");
        num.className = "slot-number planet-slot-num";
        num.textContent = String(index + 1);
        num.setAttribute("aria-hidden", "true");

        const zone = document.createElement("div");
        zone.className = "drop-zone planet-drop";
        zone.dataset.game = gameKey;
        zone.dataset.accept = item.id;
        zone.dataset.single = "true";
        zone.setAttribute("role", "button");
        zone.setAttribute("tabindex", "0");
        zone.setAttribute("aria-label", "কক্ষপথ " + (index + 1) + ": সঠিক গ্রহ এখানে রাখো");
        zone.setAttribute("aria-dropeffect", "move");
        zone.innerHTML = '<span class="zone-label">কক্ষপথ ' + (index + 1) + '</span>';
        zone.addEventListener("keydown", onZoneKeyDown);

        slot.appendChild(num);
        slot.appendChild(zone);
        slotsWrap.appendChild(slot);
      });
    } else {
      // Linear slots (food chain) - shown as a fun trail
      data.order.forEach(function (item, index) {
        const slot = document.createElement("div");
        slot.className = "sequence-slot";
        slot.setAttribute("role", "listitem");

        const num = document.createElement("div");
        num.className = "slot-number";
        num.textContent = String(index + 1);
        num.setAttribute("aria-hidden", "true");

        const zone = document.createElement("div");
        zone.className = "drop-zone";
        zone.dataset.game = gameKey;
        zone.dataset.accept = item.id;
        zone.dataset.single = "true";
        zone.setAttribute("role", "button");
        zone.setAttribute("tabindex", "0");
        zone.setAttribute("aria-label", "ঘর " + (index + 1) + ": সঠিক জিনিস এখানে রাখো");
        zone.setAttribute("aria-dropeffect", "move");
        zone.innerHTML = '<span class="zone-label">এখানে রাখো</span>';
        zone.addEventListener("keydown", onZoneKeyDown);

        slot.appendChild(num);
        slot.appendChild(zone);
        slotsWrap.appendChild(slot);
      });
    }

    // Build draggable pieces (shuffled)
    shuffle(data.order).forEach(function (item) {
      const piece = createPiece({
        id: item.id,
        label: item.text,
        emoji: item.emoji,
        explanation: item.explanation,
        gameKey: gameKey
      });
      piecesBank.appendChild(piece);
    });
  }

  // -------------------- PIECE CREATION --------------------

  function createPiece(opts) {
    // opts: { id, label, emoji, explanation, gameKey, acceptValue }
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "piece";
    btn.dataset.id = opts.id;
    btn.dataset.game = opts.gameKey;
    btn.dataset.label = opts.label;
    btn.dataset.explanation = opts.explanation || "";
    if (opts.acceptValue) {
      btn.dataset.answer = opts.acceptValue;
    }
    btn.setAttribute("aria-grabbed", "false");
    btn.setAttribute("aria-label", opts.label + "। বেছে নিতে Enter চাপো।");
    // role listitem for semantics inside bank
    btn.setAttribute("role", "listitem");

    btn.innerHTML =
      '<span class="piece-emoji" aria-hidden="true">' + (opts.emoji || "🔹") + '</span>' +
      '<span class="piece-text">' + escapeHtml(opts.label) + '</span>';

    makeDraggable(btn);
    return btn;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // -------------------- HINTS & RESET BUTTONS --------------------

  function setupControls() {
    // Hint buttons
    $("cell-hint-btn").addEventListener("click", function () { showHint("cell", GAME_DATA.cell.hint); });
    $("matter-hint-btn").addEventListener("click", function () { showHint("matter", GAME_DATA.matter.hint); });
    $("foodChain-hint-btn").addEventListener("click", function () { showHint("foodChain", GAME_DATA.foodChain.hint); });
    $("planets-hint-btn").addEventListener("click", function () { showHint("planets", GAME_DATA.planets.hint); });

    // Reset buttons
    $("cell-reset-btn").addEventListener("click", function () { resetGame("cell"); });
    $("matter-reset-btn").addEventListener("click", function () { resetGame("matter"); });
    $("foodChain-reset-btn").addEventListener("click", function () { resetGame("foodChain"); });
    $("planets-reset-btn").addEventListener("click", function () { resetGame("planets"); });
  }

  // -------------------- INIT --------------------

  function init() {
    setupNavigation();
    setupControls();
    setupModal();
    // Global pointer listeners as fallback so drag keeps working even if capture is lost
    window.addEventListener("pointermove", onPointerMove, { passive: false });
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);

    // Prepare totals from data (for initial display if needed)
    gameState.cell.total = GAME_DATA.cell.labels.length;
    gameState.matter.total = GAME_DATA.matter.items.length;
    gameState.foodChain.total = GAME_DATA.foodChain.order.length;
    gameState.planets.total = GAME_DATA.planets.order.length;

    // Show home screen
    showScreen("home");
  }

  // Run when DOM is ready
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

})();
