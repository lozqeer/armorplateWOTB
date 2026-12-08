/**
 * Клиентский UI-контроллер калькулятора засвета.
 *
 * Clean Code & DRY:
 * - Не дублирует формулы расчёта засвета на клиенте, а запрашивает единый
 *   серверный сервис через GET /api/spotting.
 * - Обновляет DOM исключительно через textContent (без innerHTML — защита от DOM-XSS).
 */
(() => {
    const form = document.getElementById("spotting-form");
    if (!form) return;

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
        obsBaseView: document.getElementById("obs-base-view"),
        obsBaseCamo: document.getElementById("obs-base-camo"),
        obsBaseClass: document.getElementById("obs-base-class"),
        tgtBaseView: document.getElementById("tgt-base-view"),
        tgtBaseCamo: document.getElementById("tgt-base-camo"),
        tgtBaseClass: document.getElementById("tgt-base-class"),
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

    let activeController = null;

    function buildQueryParams() {
        const params = new URLSearchParams();
        params.set("observer_id", els.obsSelect.value);
        params.set("target_id", els.tgtSelect.value);
        if (els.obsOptics.checked) params.set("obs_optics", "true");
        if (els.obsCamo.checked) params.set("obs_camo", "true");
        if (Number(els.obsBush.value) > 0) params.set("obs_bush", els.obsBush.value);
        if (els.tgtOptics.checked) params.set("tgt_optics", "true");
        if (els.tgtCamo.checked) params.set("tgt_camo", "true");
        if (Number(els.tgtBush.value) > 0) params.set("tgt_bush", els.tgtBush.value);
        return params;
    }

    function applyBaseSpecs(prefix, tank) {
        els[`${prefix}BaseView`].textContent = `${tank.base_view_range} м`;
        els[`${prefix}BaseCamo`].textContent = `${tank.base_concealment_pct}%`;
        els[`${prefix}BaseClass`].textContent = tank.tank_class;
    }

    function applyDirectionMetrics(prefix, metrics) {
        els[`${prefix}EffView`].textContent = `${metrics.effective_view_range} м`;
        els[`${prefix}SpotStill`].textContent = `${metrics.spot_still} м`;
        els[`${prefix}SpotMove`].textContent = `${metrics.spot_move} м`;
        els[`${prefix}SpotFire`].textContent = `${metrics.spot_fire} м`;
        els[`${prefix}CamoStill`].textContent = `${metrics.camo_still_pct}%`;
        els[`${prefix}CamoMove`].textContent = `${metrics.camo_move_pct}%`;
        els[`${prefix}CamoFire`].textContent = `${metrics.camo_fire_pct}%`;
        els[`${prefix}BarStill`].style.width = `${metrics.bar_still_pct}%`;
        els[`${prefix}BarMove`].style.width = `${metrics.bar_move_pct}%`;
        els[`${prefix}BarFire`].style.width = `${metrics.bar_fire_pct}%`;
    }

    async function refreshCalculation() {
        const params = buildQueryParams();
        const queryString = params.toString();
        window.history.replaceState(null, "", `/spotting?${queryString}`);

        if (activeController) activeController.abort();
        activeController = new AbortController();

        try {
            const response = await fetch(`/api/spotting?${queryString}`, {
                signal: activeController.signal,
                headers: { Accept: "application/json" },
            });
            if (!response.ok) return;

            const data = await response.json();
            if (!data.observer || !data.target || !data.result) return;

            applyBaseSpecs("obs", data.observer);
            applyBaseSpecs("tgt", data.target);

            els.obsTitle.textContent = `${data.observer.name} → обнаружит ${data.target.name}`;
            els.tgtTitle.textContent = `${data.target.name} → обнаружит ${data.observer.name}`;

            applyDirectionMetrics("obs", data.result.obs_to_tgt);
            applyDirectionMetrics("tgt", data.result.tgt_to_obs);

            els.duelStill.textContent = data.result.verdict_still;
            els.duelMove.textContent = data.result.verdict_move;
        } catch (err) {
            if (err.name !== "AbortError") {
                form.submit();
            }
        }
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
        if (control) control.addEventListener("change", refreshCalculation);
    });

    if (els.swapBtn) {
        els.swapBtn.addEventListener("click", () => {
            [els.obsSelect.value, els.tgtSelect.value] = [els.tgtSelect.value, els.obsSelect.value];
            [els.obsOptics.checked, els.tgtOptics.checked] = [els.tgtOptics.checked, els.obsOptics.checked];
            [els.obsCamo.checked, els.tgtCamo.checked] = [els.tgtCamo.checked, els.obsCamo.checked];
            [els.obsBush.value, els.tgtBush.value] = [els.tgtBush.value, els.obsBush.value];
            refreshCalculation();
        });
    }
})();
