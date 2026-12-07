(() => {
    const dataNode = document.getElementById("tanks-json");
    if (!dataNode) return;

    const tanks = JSON.parse(dataNode.textContent || "[]");
    const tanksById = new Map(tanks.map((t) => [Number(t.id), t]));

    const els = {
        obsSelect: document.getElementById("observer-select"),
        tgtSelect: document.getElementById("target-select"),
        obsOptics: document.getElementById("obs-optics"),
        obsCamo: document.getElementById("obs-camo"),
        obsBush: document.getElementById("obs-bush"),
        tgtOptics: document.getElementById("tgt-optics"),
        tgtCamo: document.getElementById("tgt-camo"),
        tgtBush: document.getElementById("tgt-bush"),
        swapBtn: document.getElementById("swap-tanks-btn"),
        obsBaseStats: document.getElementById("obs-base-stats"),
        tgtBaseStats: document.getElementById("tgt-base-stats"),
        obsTitle: document.getElementById("obs-to-tgt-title"),
        tgtTitle: document.getElementById("tgt-to-obs-title"),
        obsEffView: document.getElementById("obs-eff-view"),
        tgtEffView: document.getElementById("tgt-eff-view"),
        obsSpotStill: document.getElementById("obs-spot-still"),
        obsSpotMove: document.getElementById("obs-spot-move"),
        obsSpotFire: document.getElementById("obs-spot-fire"),
        obsCamoStill: document.getElementById("obs-camo-still"),
        obsCamoMove: document.getElementById("obs-camo-move"),
        obsCamoFire: document.getElementById("obs-camo-fire"),
        obsBarStill: document.getElementById("obs-bar-still"),
        obsBarMove: document.getElementById("obs-bar-move"),
        obsBarFire: document.getElementById("obs-bar-fire"),
        tgtSpotStill: document.getElementById("tgt-spot-still"),
        tgtSpotMove: document.getElementById("tgt-spot-move"),
        tgtSpotFire: document.getElementById("tgt-spot-fire"),
        tgtCamoStill: document.getElementById("tgt-camo-still"),
        tgtCamoMove: document.getElementById("tgt-camo-move"),
        tgtCamoFire: document.getElementById("tgt-camo-fire"),
        tgtBarStill: document.getElementById("tgt-bar-still"),
        tgtBarMove: document.getElementById("tgt-bar-move"),
        tgtBarFire: document.getElementById("tgt-bar-fire"),
        duelStill: document.getElementById("duel-still-verdict"),
        duelMove: document.getElementById("duel-move-verdict"),
    };

    const clamp = (val, min, max) => Math.min(max, Math.max(min, val));
    const round1 = (val) => Math.round(val * 10) / 10;

    function computeDirection(observer, target, obsOptics, tgtCamo, tgtBush) {
        const viewRange = observer.base_view_range * (obsOptics ? 1.1 : 1.0);
        const baseCamo = target.base_concealment;
        const moveBase = target.tank_class === "ЛТ" ? baseCamo : baseCamo * 0.6;
        const fireBase = baseCamo * 0.25;

        const camoAdd = tgtCamo ? 0.03 : 0.0;
        const bushAdd = clamp(Number(tgtBush) || 0, 0, 0.5);

        const cStill = clamp(baseCamo + camoAdd + bushAdd, 0, 0.95);
        const cMove = clamp(moveBase + camoAdd + bushAdd, 0, 0.95);
        const cFire = clamp(fireBase + camoAdd, 0, 0.95);

        const spotDist = (v, c) => round1(clamp(v - (v - 50) * c, 50, 445));

        return {
            effectiveViewRange: round1(viewRange),
            camoStillPct: round1(cStill * 100),
            camoMovePct: round1(cMove * 100),
            camoFirePct: round1(cFire * 100),
            spotStill: spotDist(viewRange, cStill),
            spotMove: spotDist(viewRange, cMove),
            spotFire: spotDist(viewRange, cFire),
        };
    }

    function renderMiniStats(el, tank) {
        el.innerHTML =
            `Обзор: <strong>${tank.base_view_range} м</strong> • ` +
            `Базовая маскировка: <strong>${round1(tank.base_concealment * 100)}%</strong> • ` +
            `Класс: <strong>${tank.tank_class}</strong>`;
    }

    function applyDirectionUI(prefix, res) {
        els[`${prefix}EffView`].textContent = `${res.effectiveViewRange} м`;
        els[`${prefix}SpotStill`].textContent = `${res.spotStill} м`;
        els[`${prefix}SpotMove`].textContent = `${res.spotMove} м`;
        els[`${prefix}SpotFire`].textContent = `${res.spotFire} м`;
        els[`${prefix}CamoStill`].textContent = `${res.camoStillPct}%`;
        els[`${prefix}CamoMove`].textContent = `${res.camoMovePct}%`;
        els[`${prefix}CamoFire`].textContent = `${res.camoFirePct}%`;
        els[`${prefix}BarStill`].style.width = `${round1((res.spotStill / 445) * 100)}%`;
        els[`${prefix}BarMove`].style.width = `${round1((res.spotMove / 445) * 100)}%`;
        els[`${prefix}BarFire`].style.width = `${round1((res.spotFire / 445) * 100)}%`;
    }

    function recalculate() {
        const observer = tanksById.get(Number(els.obsSelect.value));
        const target = tanksById.get(Number(els.tgtSelect.value));
        if (!observer || !target) return;

        renderMiniStats(els.obsBaseStats, observer);
        renderMiniStats(els.tgtBaseStats, target);

        els.obsTitle.textContent = `${observer.name} → обнаружит ${target.name}`;
        els.tgtTitle.textContent = `${target.name} → обнаружит ${observer.name}`;

        const obsToTgt = computeDirection(
            observer,
            target,
            els.obsOptics.checked,
            els.tgtCamo.checked,
            els.tgtBush.value
        );
        const tgtToObs = computeDirection(
            target,
            observer,
            els.tgtOptics.checked,
            els.obsCamo.checked,
            els.obsBush.value
        );

        applyDirectionUI("obs", obsToTgt);
        applyDirectionUI("tgt", tgtToObs);

        const deltaStill = round1(obsToTgt.spotStill - tgtToObs.spotStill);
        if (deltaStill > 0) {
            els.duelStill.textContent = `${observer.name} пересвечивает ${target.name} на ${deltaStill} м раньше (${obsToTgt.spotStill} м против ${tgtToObs.spotStill} м)`;
        } else if (deltaStill < 0) {
            els.duelStill.textContent = `${target.name} пересвечивает ${observer.name} на ${Math.abs(deltaStill)} м раньше (${tgtToObs.spotStill} м против ${obsToTgt.spotStill} м)`;
        } else {
            els.duelStill.textContent = `Взаимный засвет одновременно на дистанции ${obsToTgt.spotStill} м`;
        }

        const deltaMove = round1(obsToTgt.spotMove - tgtToObs.spotMove);
        if (deltaMove > 0) {
            els.duelMove.textContent = `${observer.name} пересвечивает ${target.name} в движении на ${deltaMove} м раньше`;
        } else if (deltaMove < 0) {
            els.duelMove.textContent = `${target.name} пересвечивает ${observer.name} в движении на ${Math.abs(deltaMove)} м раньше`;
        } else {
            els.duelMove.textContent = `Одновременный засвет в движении на ${obsToTgt.spotMove} м`;
        }

        const params = new URLSearchParams();
        params.set("observer_id", String(observer.id));
        params.set("target_id", String(target.id));
        if (els.obsOptics.checked) params.set("obs_optics", "true");
        if (els.obsCamo.checked) params.set("obs_camo", "true");
        if (Number(els.obsBush.value) > 0) params.set("obs_bush", els.obsBush.value);
        if (els.tgtOptics.checked) params.set("tgt_optics", "true");
        if (els.tgtCamo.checked) params.set("tgt_camo", "true");
        if (Number(els.tgtBush.value) > 0) params.set("tgt_bush", els.tgtBush.value);
        window.history.replaceState(null, "", `/spotting?${params.toString()}`);
    }

    [
        els.obsSelect,
        els.tgtSelect,
        els.obsOptics,
        els.obsCamo,
        els.obsBush,
        els.tgtOptics,
        els.tgtCamo,
        els.tgtBush,
    ].forEach((control) => {
        if (control) control.addEventListener("change", recalculate);
    });

    if (els.swapBtn) {
        els.swapBtn.addEventListener("click", () => {
            const tmpId = els.obsSelect.value;
            els.obsSelect.value = els.tgtSelect.value;
            els.tgtSelect.value = tmpId;

            const tmpOptics = els.obsOptics.checked;
            els.obsOptics.checked = els.tgtOptics.checked;
            els.tgtOptics.checked = tmpOptics;

            const tmpCamo = els.obsCamo.checked;
            els.obsCamo.checked = els.tgtCamo.checked;
            els.tgtCamo.checked = tmpCamo;

            const tmpBush = els.obsBush.value;
            els.obsBush.value = els.tgtBush.value;
            els.tgtBush.value = tmpBush;

            recalculate();
        });
    }
})();
