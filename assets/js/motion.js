/* Visual behaviour only. The app owns the current month and all saved records. */
const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
const limit = (x, min, max) => Math.min(max, Math.max(min, x));

function lightAt(date) {
  const hour = date.getHours() + date.getMinutes() / 60;
  const phase = hour < 5 || hour >= 21 ? "night"
    : hour < 9 ? "dawn" : hour < 17 ? "day" : "sunset";
  // A shallow arc keeps the sun visible in the cropped phone layout.
  const day = limit((hour - 5) / 16, 0, 1);
  const height = Math.sin(Math.PI * day);
  return {
    phase,
    x: 445 + 66 * day,
    y: 138 - height * 81,
    scale: 1.05 - height * .38,
  };
}

function updateLight(now = new Date()) {
  const hero = document.querySelector(".earning");
  if (!hero) return;
  const { phase, x, y, scale } = lightAt(now);
  hero.dataset.phase = phase;
  const sun = hero.querySelector(".sun");
  if (!sun) return;
  sun.style.transform = "translate(" + x + "px," + y + "px) scale(" + scale + ")";
  hero.querySelector(".reflection").style.transform =
    "translateX(" + (phase === "night" ? 20 : x - 474) + "px)";
}

async function mountValley() {
  const host = document.querySelector(".scenery");
  // The standalone build ships the same vector artwork inside a template.
  const template = document.getElementById("inline-valley");
  if (template) {
    host.append(template.content.cloneNode(true));
  } else {
    const response = await fetch("assets/valley.svg");
    if (!response.ok) throw new Error("valley.svg " + response.status);
    const svg = new DOMParser().parseFromString(await response.text(), "image/svg+xml").documentElement;
    if (svg.localName !== "svg") throw new Error("Bad valley.svg");
    host.append(document.importNode(svg, true));
  }
  updateLight();
}

function initLandscape() {
  mountValley().catch(err => console.warn("Не удалось загрузить пейзаж", err));
  let minuteTimer;
  function refresh() {
    clearTimeout(minuteTimer);
    if (document.hidden) return;
    updateLight();
    minuteTimer = setTimeout(refresh, 60050 - Date.now() % 60000);
  }
  refresh();
  window.addEventListener("pageshow", refresh);
  document.addEventListener("visibilitychange", refresh);
}

/* Interpolate only the visible digits. Assistive technology gets the final
   total immediately, and interrupted counts resume at the displayed value. */
function updateTotal(screen, previous, format) {
  const digits = screen.querySelector("[data-rubles]");
  if (!digits || !previous || reduced.matches || !screen.classList.contains("active")) return;
  const from = Number(previous.dataset.shown ?? previous.dataset.rubles);
  const to = Number(digits.dataset.rubles);
  if (!Number.isFinite(from) || !Number.isFinite(to) || from === to) return;

  const start = performance.now();
  function draw(now) {
    if (!digits.isConnected) return;
    const skip = reduced.matches || document.hidden || !screen.classList.contains("active");
    const t = skip ? 1 : limit((now - start) / 400, 0, 1);
    const value = Math.round(to + (from - to) * (1 - t) ** 3);
    if (Number(digits.dataset.shown) !== value) {
      digits.textContent = format(value);
      digits.dataset.shown = String(value);
    }
    if (t < 1) requestAnimationFrame(draw);
  }
  draw(start);
}

function animate(node, frames, duration, easing = "cubic-bezier(.2,.8,.25,1)") {
  if (!node?.animate || reduced.matches) return;
  return node.animate(frames, { duration, easing });
}

function syncTabs(activeChanged = true) {
  const tabs = document.querySelector(".tabs");
  const marker = tabs?.querySelector(".tab-marker");
  const active = tabs?.querySelector("button.active");
  if (!marker || !active) return;
  const x = active.offsetLeft;
  const width = active.offsetWidth;
  const before = marker.getBoundingClientRect();
  const oldX = before.left - tabs.getBoundingClientRect().left;
  marker.getAnimations().forEach(a => a.cancel());
  marker.style.width = width + "px";
  marker.style.transform = "translateX(" + x + "px)";
  if (!activeChanged || !before.width || !width || Math.abs(oldX - x) < 1) return;
  const direction = Math.sign(x - oldX);
  const pose = (left, sx, sy, offset) => ({
    transform: "translateX(" + left + "px) scale(" + sx + "," + sy + ")", offset
  });
  const start = oldX + (before.width - width) / 2;
  animate(marker, [
    pose(start, before.width / width, 1, 0),
    pose(start + (x - start) * .54, 1.17, .94, .36),
    pose(x + direction * 2, .98, 1.02, .76),
    pose(x, 1, 1, 1)
  ], 390, "cubic-bezier(.32,.08,.28,1)");
  animate(active.querySelector("svg"), [
    {transform:"scale(.92)"}, {transform:"scale(1.13)"}, {transform:"scale(1)"}
  ], 350);
}

function initTabs() {
  const tabs = document.querySelector(".tabs");
  const marker = document.createElement("span");
  marker.className = "tab-marker";
  marker.setAttribute("aria-hidden", "true");
  tabs.prepend(marker);
  const measure = () => syncTabs(false);
  measure();
  if (typeof ResizeObserver === "function") {
    const observer = new ResizeObserver(measure);
    observer.observe(tabs);
    tabs.querySelectorAll("button").forEach(button => observer.observe(button));
  } else {
    window.addEventListener("resize", measure);
  }
}

function selectDate() {
  animate(document.querySelector("#cal .selected .d"), [
    {transform:"scale(.82)"}, {transform:"scale(1.09)"}, {transform:"scale(1)"}
  ], 320);
}

const translate = x => "translate3d(" + x + "px,0,0)";
const spring = "cubic-bezier(.19,.84,.29,1.055)";

function prepareNeighbor(grid) {
  grid.removeAttribute("id");
  grid.classList.add("neighbor");
  grid.setAttribute("aria-hidden","true");
  grid.inert = true;
}

// The app commits the new month synchronously. Continue from the exact position
// of the drag using the detached old grid, so rapid arrow taps never queue.
function revealMonth(outgoing, dir, offset, oldHeight) {
  const current = document.querySelector("#cal");
  if (!outgoing || !current?.animate || reduced.matches) return;
  const stage = current.parentElement;
  const width = stage.clientWidth;
  const newHeight = stage.offsetHeight;
  const distance = width + 10;
  const duration = Math.max(175, 340 - 150 * Math.abs(offset) / distance);
  prepareNeighbor(outgoing);
  outgoing.style.height = oldHeight + "px";
  outgoing.style.transform = translate(-dir * distance);
  stage.append(outgoing);
  const slide = (node, from, to) => animate(node,
    [{transform:translate(from)}, {transform:translate(to)}], duration, spring);
  slide(current, dir * distance + offset, 0);
  const exit = slide(outgoing, offset, -dir * distance);
  exit.onfinish = exit.oncancel = () => outgoing.remove();
  if (oldHeight !== newHeight && window.innerWidth < 850) {
    animate(stage, [{height:oldHeight+"px"}, {height:newHeight+"px"}],duration);
  }
  animate(document.querySelector(".calendar .period h2"), [
    {opacity:.55,transform:translate(dir * 11)}, {opacity:1,transform:translate(0)}
  ], duration);
}

function dragCalendar(stage, { preview, changeMonth }) {
  const grid = stage.querySelector("#cal");
  const distance = stage.clientWidth + 10;
  let neighbor, dir, offset = 0;
  stage.getAnimations().forEach(a => a.cancel());
  grid.getAnimations().forEach(a => a.cancel());
  stage.querySelectorAll(".neighbor").forEach(el => el.remove());
  stage.classList.add("dragging");
  return {
    move(dx) {
      offset = limit(dx, -distance, distance);
      const next = dx < 0 ? 1 : -1;
      if (reduced.matches) return;
      if (dir !== next) {
        neighbor?.remove();
        dir = next;
        const template = document.createElement("template");
        template.innerHTML = preview(dir);
        neighbor = template.content.firstElementChild;
        prepareNeighbor(neighbor);
        stage.append(neighbor);
      }
      grid.style.transform = translate(offset);
      neighbor.style.transform = translate(offset + dir * distance);
    },
    end(cancelled, velocity) {
      stage.classList.remove("dragging");
      if (!grid.isConnected) return;
      const far = Math.abs(offset) >= Math.min(115, distance * .25);
      const flick = Math.abs(offset) > 31 && Math.sign(offset) * velocity > .55;
      if (!cancelled && (far || flick)) {
        changeMonth(offset < 0 ? 1 : -1, offset);
        return;
      }
      grid.style.transform = "";
      if (!neighbor) return;
      animate(grid, [{transform:translate(offset)}, {transform:translate(0)}],280,spring);
      const back = animate(neighbor, [
        {transform:translate(offset + dir * distance)}, {transform:translate(dir * distance)}
      ],280,spring);
      if (back) back.onfinish = back.oncancel = () => neighbor.remove();
      else neighbor.remove();
    }
  };
}

function setRevealed(row, open) {
  row.classList.toggle("revealed", open);
  row.classList.remove("dragging");
  row.style.removeProperty("--slide");
  row.querySelector(".swipe-delete").disabled = !open;
}

function dismissRow(except = null, root = document) {
  const open = root.querySelector(".swipe-row.revealed");
  if (open && open !== except) setRevealed(open, false);
  return Boolean(open);
}

function dragRow(row) {
  const wasOpen = row.classList.contains("revealed");
  const width = row.querySelector(".swipe-delete").offsetWidth;
  let pos = wasOpen ? -width : 0;
  row.classList.add("dragging");
  return {
    move(dx) {
      pos = limit((wasOpen ? -width : 0) + dx, -width, 0);
      if (!reduced.matches) row.style.setProperty("--slide", pos + "px");
    },
    end(cancelled, velocity) {
      const open = cancelled ? wasOpen : pos + velocity * 55 < -width * .5;
      setRevealed(row, open);
    }
  };
}

function dragSheet(panel, close) {
  const backdrop = document.querySelector("#backdrop");
  const height = panel.offsetHeight;
  let pos = 0;
  panel.classList.add("dragging");
  backdrop.classList.add("dragging");
  return {
    move(dy) {
      pos = limit(dy, 0, height);
      if (reduced.matches) return;
      panel.style.transform = "translate3d(-50%," + pos + "px,0)";
      backdrop.style.opacity = String(1 - pos / height);
    },
    end(cancelled, velocity) {
      panel.classList.remove("dragging");
      backdrop.classList.remove("dragging");
      panel.style.transform = "";
      backdrop.style.opacity = "";
      if (!cancelled && (pos > Math.min(110, height * .24) || (pos > 28 && velocity > .6))) close();
    }
  };
}

// A single pointer owner for each gesture. Leave vertical scrolling, pinch zoom
// and edge navigation to the browser. A swipe can reveal a button, never delete.
function initGestures(actions) {
  let track = null;
  let blockTap = false;
  // Browsers can treat a quick swipe as a fling and swallow the next tap.
  // Prevent that only after we have taken ownership of a single-finger drag.
  function stopFling(e) {
    if (track?.drag && e.cancelable && e.touches.length === 1) e.preventDefault();
  }
  function finish(cancelled) {
    const t = track;
    track = null;
    t?.host.removeEventListener("touchmove", stopFling);
    if (!t?.drag) return;
    const velocity = performance.now() - t.lastAt < 90 ? t.speed : 0;
    t.drag.end(cancelled, velocity);
    if (t.host.hasPointerCapture(t.id)) t.host.releasePointerCapture(t.id);
  }

  document.addEventListener("pointerdown", e => {
    if (track) finish(true);
    blockTap = false;
    if (!e.isPrimary || e.button !== 0) return;
    const row = e.target.closest(".swipe-row");
    dismissRow(row);
    if (e.target.closest(".swipe-delete")) return;
    const stage = e.target.closest(".month-pages");
    const sheet = window.innerWidth < 850 && !e.target.closest("button") &&
      e.target.closest(".sheet-grip,.sheet-head") && e.target.closest(".sheet.open");
    const host = row || stage || sheet;
    if (!host) return;
    if (!sheet && e.pointerType === "touch" && (e.clientX < 18 || e.clientX > innerWidth-18)) return;
    if (e.pointerType === "touch") host.addEventListener("touchmove", stopFling, {passive:false});
    track = {
      host, id:e.pointerId, x:e.clientX, y:e.clientY, vertical:!!sheet, last:0,
      lastAt:performance.now(), speed:0,
      start: () => row ? dragRow(row) : stage ? dragCalendar(stage, actions) : dragSheet(sheet, actions.closeSheet)
    };
  }, true);

  document.addEventListener("pointermove", e => {
    const t = track;
    if (!t || t.id !== e.pointerId) return;
    if (!t.host.isConnected) return finish(true);
    const dx = e.clientX - t.x;
    const dy = e.clientY - t.y;
    const primary = t.vertical ? dy : dx;
    if (!t.drag) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 7) return;
      if (Math.abs(primary) < Math.abs(t.vertical ? dx : dy) * 1.14) {
        finish(true);
        return;
      }
      blockTap = true;
      t.host.setPointerCapture(t.id);
      t.drag = t.start();
    }
    const now = performance.now();
    const dt = now - t.lastAt;
    if (dt >= 6) {
      t.speed = (primary - t.last) / dt;
      t.last = primary;
      t.lastAt = now;
    }
    t.drag.move(primary);
  }, {passive:true});

  document.addEventListener("pointerup", e => { if (track?.id === e.pointerId) finish(false); });
  document.addEventListener("pointercancel", e => { if (track?.id === e.pointerId) finish(true); });
  window.addEventListener("blur", () => finish(true));
  window.addEventListener("resize", () => finish(true));
  document.addEventListener("click", e => {
    const open = e.target.closest(".swipe-row.revealed");
    const ghost = blockTap && e.detail !== 0;
    if (!ghost && !(open && !e.target.closest(".swipe-delete"))) return;
    if (!ghost) setRevealed(open, false);
    blockTap = false;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
}

function init(actions) {
  initLandscape();
  initTabs();
  initGestures(actions);
  reduced.addEventListener?.("change", () => {
    if (!reduced.matches) return;
    for (const animation of document.getAnimations()) {
      if (animation.effect?.getTiming().iterations !== Infinity) animation.finish();
    }
  });
}

export { init, lightAt, updateLight, syncTabs, updateTotal, selectDate, revealMonth, dismissRow };
