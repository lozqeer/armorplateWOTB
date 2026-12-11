/**
 * Клиентский UI-контроллер калькулятора засвета.
 *
 * Clean Code & DRY:
 * - Не дублирует формулы расчёта засвета на клиенте, а запрашивает единый
 *   серверный сервис через GET /api/spotting.
 * - Использует понятные имена переменных без сокращений и обновляет DOM
 *   исключительно через textContent (защита от DOM-XSS).
 */
(() => {
    const spottingForm = document.getElementById("spotting-form");
    if (!spottingForm) return;

    const elements = {
        observerSelect: document.getElementById("observer-select"),
        targetSelect: document.getElementById("target-select"),
        observerOpticsCheckbox: document.getElementById("obs-optics"),
        observerCamoCheckbox: document.getElementById("obs-camo"),
        observerBushSelect: document.getElementById("obs-bush"),
        targetOpticsCheckbox: document.getElementById("tgt-optics"),
        targetCamoCheckbox: document.getElementById("tgt-camo"),
        targetBushSelect: document.getElementById("tgt-bush"),
        swapTanksButton: document.getElementById("swap-tanks-btn"),
        observerBaseView: document.getElementById("obs-base-view"),
        observerBaseCamo: document.getElementById("obs-base-camo"),
        observerBaseClass: document.getElementById("obs-base-class"),
        targetBaseView: document.getElementById("tgt-base-view"),
        targetBaseCamo: document.getElementById("tgt-base-camo"),
        targetBaseClass: document.getElementById("tgt-base-class"),
        observerDirectionTitle: document.getElementById("obs-to-tgt-title"),
        targetDirectionTitle: document.getElementById("tgt-to-obs-title"),
        observerEffectiveView: document.getElementById("obs-eff-view"),
        targetEffectiveView: document.getElementById("tgt-eff-view"),
        observerSpotStill: document.getElementById("obs-spot-still"),
        observerSpotMove: document.getElementById("obs-spot-move"),
        observerSpotFire: document.getElementById("obs-spot-fire"),
        observerCamoStill: document.getElementById("obs-camo-still"),
        observerCamoMove: document.getElementById("obs-camo-move"),
        observerCamoFire: document.getElementById("obs-camo-fire"),
        observerBarStill: document.getElementById("obs-bar-still"),
        observerBarMove: document.getElementById("obs-bar-move"),
        observerBarFire: document.getElementById("obs-bar-fire"),
        targetSpotStill: document.getElementById("tgt-spot-still"),
        targetSpotMove: document.getElementById("tgt-spot-move"),
        targetSpotFire: document.getElementById("tgt-spot-fire"),
        targetCamoStill: document.getElementById("tgt-camo-still"),
        targetCamoMove: document.getElementById("tgt-camo-move"),
        targetCamoFire: document.getElementById("tgt-camo-fire"),
        targetBarStill: document.getElementById("tgt-bar-still"),
        targetBarMove: document.getElementById("tgt-bar-move"),
        targetBarFire: document.getElementById("tgt-bar-fire"),
        duelStillVerdict: document.getElementById("duel-still-verdict"),
        duelMoveVerdict: document.getElementById("duel-move-verdict"),
    };

    let activeRequestController = null;

    function buildQueryParams() {
        const params = new URLSearchParams();
        params.set("observer_id", elements.observerSelect.value);
        params.set("target_id", elements.targetSelect.value);
        if (elements.observerOpticsCheckbox.checked) params.set("obs_optics", "true");
        if (elements.observerCamoCheckbox.checked) params.set("obs_camo", "true");
        if (Number(elements.observerBushSelect.value) > 0) {
            params.set("obs_bush", elements.observerBushSelect.value);
        }
        if (elements.targetOpticsCheckbox.checked) params.set("tgt_optics", "true");
        if (elements.targetCamoCheckbox.checked) params.set("tgt_camo", "true");
        if (Number(elements.targetBushSelect.value) > 0) {
            params.set("tgt_bush", elements.targetBushSelect.value);
        }
        return params;
    }

    function applyBaseSpecs(roleKey, tank) {
        elements[`${roleKey}BaseView`].textContent = `${tank.base_view_range} м`;
        elements[`${roleKey}BaseCamo`].textContent = `${tank.base_concealment_pct}%`;
        elements[`${roleKey}BaseClass`].textContent = tank.tank_class;
    }

    function applyDirectionMetrics(roleKey, metrics) {
        elements[`${roleKey}EffectiveView`].textContent = `${metrics.effective_view_range} м`;
        elements[`${roleKey}SpotStill`].textContent = `${metrics.spot_still} м`;
        elements[`${roleKey}SpotMove`].textContent = `${metrics.spot_move} м`;
        elements[`${roleKey}SpotFire`].textContent = `${metrics.spot_fire} м`;
        elements[`${roleKey}CamoStill`].textContent = `${metrics.camo_still_pct}%`;
        elements[`${roleKey}CamoMove`].textContent = `${metrics.camo_move_pct}%`;
        elements[`${roleKey}CamoFire`].textContent = `${metrics.camo_fire_pct}%`;
        elements[`${roleKey}BarStill`].style.width = `${metrics.bar_still_pct}%`;
        elements[`${roleKey}BarMove`].style.width = `${metrics.bar_move_pct}%`;
        elements[`${roleKey}BarFire`].style.width = `${metrics.bar_fire_pct}%`;
    }

    function swapSelectedTanks() {
        [elements.observerSelect.value, elements.targetSelect.value] = [
            elements.targetSelect.value,
            elements.observerSelect.value,
        ];
        [elements.observerOpticsCheckbox.checked, elements.targetOpticsCheckbox.checked] = [
            elements.targetOpticsCheckbox.checked,
            elements.observerOpticsCheckbox.checked,
        ];
        [elements.observerCamoCheckbox.checked, elements.targetCamoCheckbox.checked] = [
            elements.targetCamoCheckbox.checked,
            elements.observerCamoCheckbox.checked,
        ];
        [elements.observerBushSelect.value, elements.targetBushSelect.value] = [
            elements.targetBushSelect.value,
            elements.observerBushSelect.value,
        ];
    }

    async function refreshCalculation() {
        const queryString = buildQueryParams().toString();
        window.history.replaceState(null, "", `/spotting?${queryString}`);

        if (activeRequestController) activeRequestController.abort();
        activeRequestController = new AbortController();

        try {
            const response = await fetch(`/api/spotting?${queryString}`, {
                signal: activeRequestController.signal,
                headers: { Accept: "application/json" },
            });
            if (!response.ok) return;

            const payload = await response.json();
            if (!payload.observer || !payload.target || !payload.result) return;

            applyBaseSpecs("observer", payload.observer);
            applyBaseSpecs("target", payload.target);

            elements.observerDirectionTitle.textContent =
                `${payload.observer.name} → обнаружит ${payload.target.name}`;
            elements.targetDirectionTitle.textContent =
                `${payload.target.name} → обнаружит ${payload.observer.name}`;

            applyDirectionMetrics("observer", payload.result.obs_to_tgt);
            applyDirectionMetrics("target", payload.result.tgt_to_obs);

            elements.duelStillVerdict.textContent = payload.result.verdict_still;
            elements.duelMoveVerdict.textContent = payload.result.verdict_move;
        } catch (error) {
            if (error.name !== "AbortError") {
                spottingForm.submit();
            }
        }
    }

    const interactiveControls = [
        elements.observerSelect,
        elements.targetSelect,
        elements.observerOpticsCheckbox,
        elements.observerCamoCheckbox,
        elements.observerBushSelect,
        elements.targetOpticsCheckbox,
        elements.targetCamoCheckbox,
        elements.targetBushSelect,
    ];

    interactiveControls.forEach((control) => {
        if (control) control.addEventListener("change", refreshCalculation);
    });

    if (elements.swapTanksButton) {
        elements.swapTanksButton.addEventListener("click", () => {
            swapSelectedTanks();
            refreshCalculation();
        });
    }
})();
