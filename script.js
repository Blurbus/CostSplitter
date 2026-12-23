(() => {
  "use strict";

  const STORAGE_KEY = "rent_split_calc_v6";
  const PRORATE_DAYS = 23; // Jan 9 to Jan 31 (23 of 31 days)
  const JAN_DAYS = 31;
  const PRORATE = PRORATE_DAYS / JAN_DAYS;
  const MOVEIN_EXTRA_FEE = 175;
  const RESERVATION_FEE = 1;

  // Exact lease quote defaults ($2,045 rent + $183 fees = $2,228/mo)
  const DEFAULTS = {
    extra: 60, // Master pays +$60 above even split -> other two save $30 each
    includeUtilities: true,
    autopay: false, // -$20/mo off total apartment bill
    disneyWaiver: true, // Waives the $175 move-in fee
    proportionalMoveIn: false, // Default: Split Jan 9 move-in evenly (fair!)
    nameMaster: "Jakub",
    nameRm1: "Marcus",
    nameRm2: "Ethan",
    baseRent: 2045,
    fees: 183, // $12 liability + $168 bundle (internet/cable/trash/pest/smart home) + $3 admin
    autopayDiscount: 20,
    freeMonths: 2, // Feb & Mar base rent waived
    electricEst: 145,
    waterEst: 80,
    notes: ""
  };

  let state = { ...DEFAULTS };
  let calc = null;
  let toastTimer = null;
  let hashSyncTimer = null;

  const $ = (id) => document.getElementById(id);

  const fmt = (n) =>
    new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(n);

  const roundCents = (n) => Math.round(n * 100) / 100;

  // Clean base URL for GitHub Pages (strips tracking query params & old hashes)
  function getBaseUrl() {
    if (window.location.protocol === "file:") {
      return window.location.href.split("#")[0];
    }
    return `${window.location.origin}${window.location.pathname}`;
  }

  // Compact, human-readable share codes (e.g. "e=60&ap=1&el=160")
  function encodeCompact(s) {
    const p = new URLSearchParams();
    p.set("e", String(s.extra));
    if (s.includeUtilities !== DEFAULTS.includeUtilities) p.set("u", s.includeUtilities ? "1" : "0");
    if (s.autopay !== DEFAULTS.autopay) p.set("ap", s.autopay ? "1" : "0");
    if (s.disneyWaiver !== DEFAULTS.disneyWaiver) p.set("dw", s.disneyWaiver ? "1" : "0");
    if (s.proportionalMoveIn !== DEFAULTS.proportionalMoveIn) p.set("pm", s.proportionalMoveIn ? "1" : "0");
    if (s.electricEst !== DEFAULTS.electricEst) p.set("el", String(s.electricEst));
    if (s.waterEst !== DEFAULTS.waterEst) p.set("w", String(s.waterEst));
    if (s.baseRent !== DEFAULTS.baseRent) p.set("br", String(s.baseRent));
    if (s.fees !== DEFAULTS.fees) p.set("f", String(s.fees));
    if (s.autopayDiscount !== DEFAULTS.autopayDiscount) p.set("ad", String(s.autopayDiscount));
    if (s.freeMonths !== DEFAULTS.freeMonths) p.set("fm", String(s.freeMonths));
    if (s.nameMaster !== DEFAULTS.nameMaster) p.set("nm", s.nameMaster);
    if (s.nameRm1 !== DEFAULTS.nameRm1) p.set("n1", s.nameRm1);
    if (s.nameRm2 !== DEFAULTS.nameRm2) p.set("n2", s.nameRm2);
    if (s.notes) p.set("note", s.notes);
    return p.toString();
  }

  function getShareUrl() {
    return `${getBaseUrl()}#${encodeCompact(state)}`;
  }

  // Keep browser address bar synced on GitHub Pages so direct URL copy works
  function scheduleUrlSync() {
    if (window.location.protocol === "file:") return;
    clearTimeout(hashSyncTimer);
    hashSyncTimer = setTimeout(() => {
      try {
        history.replaceState(null, "", `#${encodeCompact(state)}`);
      } catch (_) {}
    }, 250);
  }

  function decodeCompact(queryStr) {
    const p = new URLSearchParams(queryStr);
    if (!p.has("e") && !p.has("el") && !p.has("w") && !p.has("ap") && !p.has("pm") && !p.has("note")) {
      return null;
    }
    const raw = {};
    if (p.has("e")) raw.extra = Number(p.get("e"));
    if (p.has("u")) raw.includeUtilities = p.get("u") === "1";
    if (p.has("ap")) raw.autopay = p.get("ap") === "1";
    if (p.has("dw")) raw.disneyWaiver = p.get("dw") === "1";
    if (p.has("pm")) raw.proportionalMoveIn = p.get("pm") === "1";
    if (p.has("el")) raw.electricEst = Number(p.get("el"));
    if (p.has("w")) raw.waterEst = Number(p.get("w"));
    if (p.has("br")) raw.baseRent = Number(p.get("br"));
    if (p.has("f")) raw.fees = Number(p.get("f"));
    if (p.has("ad")) raw.autopayDiscount = Number(p.get("ad"));
    if (p.has("fm")) raw.freeMonths = Number(p.get("fm"));
    if (p.has("nm")) raw.nameMaster = p.get("nm");
    if (p.has("n1")) raw.nameRm1 = p.get("n1");
    if (p.has("n2")) raw.nameRm2 = p.get("n2");
    if (p.has("note")) raw.notes = p.get("note");
    return raw;
  }

  // Backward-compatible Base64 decoder
  function decodeBase64(str) {
    let b64 = str.replace(/-/g, "+").replace(/_/g, "/");
    while (b64.length % 4) b64 += "=";
    const bin = atob(b64);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  }

  function sanitizeState(raw) {
    const num = (v, fb, min = 0, max = 50000) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fb;
    };
    const str = (v, fb, max = 20) =>
      typeof v === "string" && v.trim() ? v.trim().slice(0, max) : fb;
    const bool = (v, fb) => (typeof v === "boolean" ? v : fb);

    return {
      extra: num(raw.extra, DEFAULTS.extra, 0, 500),
      includeUtilities: bool(raw.includeUtilities, DEFAULTS.includeUtilities),
      autopay: bool(raw.autopay, DEFAULTS.autopay),
      disneyWaiver: bool(raw.disneyWaiver, DEFAULTS.disneyWaiver),
      proportionalMoveIn: bool(raw.proportionalMoveIn, DEFAULTS.proportionalMoveIn),
      nameMaster: str(raw.nameMaster, DEFAULTS.nameMaster),
      nameRm1: str(raw.nameRm1, DEFAULTS.nameRm1),
      nameRm2: str(raw.nameRm2, DEFAULTS.nameRm2),
      baseRent: num(raw.baseRent, DEFAULTS.baseRent, 0, 20000),
      fees: num(raw.fees, DEFAULTS.fees, 0, 5000),
      autopayDiscount: num(raw.autopayDiscount, DEFAULTS.autopayDiscount, 0, 500),
      freeMonths: Math.round(num(raw.freeMonths, DEFAULTS.freeMonths, 0, 6)),
      electricEst: num(raw.electricEst, DEFAULTS.electricEst, 0, 3000),
      waterEst: num(raw.waterEst, DEFAULTS.waterEst, 0, 2000),
      notes: typeof raw.notes === "string" ? raw.notes.trim().slice(0, 200) : ""
    };
  }

  // Funny escalating messages when slider climbs past $60
  function getFunnyMessage(extra) {
    if (extra <= 60) return null;
    if (extra <= 85) {
      return {
        tier: "funny-tier-1",
        emoji: "👀",
        text: "Whoa now, easy on the slider... we all work at Disney here, let's keep it realistic!"
      };
    }
    if (extra <= 115) {
      return {
        tier: "funny-tier-2",
        emoji: "🍚",
        text: "Hey guys, we all work at Disney here and I'm already surviving on rice — I'm not exactly a millionaire!"
      };
    }
    if (extra < 150) {
      return {
        tier: "funny-tier-3",
        emoji: "💸",
        text: "At this rate I'm gonna have to start selling rice out of the master bathroom just to make rent."
      };
    }
    return {
      tier: "funny-tier-3",
      emoji: "🚨",
      text: "Alright, who maxed out the slider?! Unless that bathroom comes with Bob Iger's paycheck, slide that back down!"
    };
  }

  function compute(s) {
    const activeDiscount = s.autopay ? s.autopayDiscount : 0;
    const netFees = Math.max(0, s.fees - activeDiscount);
    const wholeApt = s.baseRent + netFees;
    const wholeUtil = s.electricEst + s.waterEst;
    const wholeAllIn = wholeApt + wholeUtil;

    // Even 3-way baseline
    const evenBase = s.baseRent / 3;
    const feePP = netFees / 3;
    const electricPP = s.electricEst / 3;
    const waterPP = s.waterEst / 3;
    const utilPP = wholeUtil / 3;
    const evenApt = evenBase + feePP;
    const evenAllIn = evenApt + utilPP;

    // Master split (+extra for master, -extra/2 for each other roommate)
    const otherSave = s.extra / 2;
    const gap = s.extra + otherSave;

    const masterBase = evenBase + s.extra;
    const otherBase = Math.max(0, evenBase - otherSave);

    const masterApt = masterBase + feePP;
    const otherApt = otherBase + feePP;

    const masterAllIn = masterApt + utilPP;
    const otherAllIn = otherApt + utilPP;

    // Free base-rent months (Feb & Mar): base rent is $0, fees & utilities split evenly
    const freeAptPP = feePP;
    const freeAllInPP = feePP + utilPP;

    // 12-month true monthly average
    const paidMos = Math.max(0, 12 - s.freeMonths);
    const evenAvgApt = (paidMos * evenBase + 12 * feePP) / 12;
    const masterAvgApt = (paidMos * masterBase + 12 * feePP) / 12;
    const otherAvgApt = (paidMos * otherBase + 12 * feePP) / 12;

    const evenAvgAllIn = evenAvgApt + utilPP;
    const masterAvgAllIn = masterAvgApt + utilPP;
    const otherAvgAllIn = otherAvgApt + utilPP;

    // Jan 9 Move-In (Prorated 23/31 days)
    const janRent = roundCents(s.baseRent * PRORATE); // $1,517.26
    const janFees = roundCents(s.fees * PRORATE); // $135.77
    const activeExtraFee = s.disneyWaiver ? 0 : MOVEIN_EXTRA_FEE;
    const wholeMoveIn = roundCents(janRent + janFees + activeExtraFee); // $1,653.03 or $1,828.03

    const evenMoveIn = wholeMoveIn / 3;
    const shift = s.extra * PRORATE;
    const proratedMasterMoveIn = janRent / 3 + shift + (janFees + activeExtraFee) / 3;
    const proratedOtherMoveIn = Math.max(0, janRent / 3 - shift / 2 + (janFees + activeExtraFee) / 3);

    const masterMoveIn = s.proportionalMoveIn && s.extra > 0 ? proratedMasterMoveIn : evenMoveIn;
    const otherMoveIn = s.proportionalMoveIn && s.extra > 0 ? proratedOtherMoveIn : evenMoveIn;

    return {
      activeDiscount,
      netFees,
      wholeApt,
      wholeUtil,
      wholeAllIn,
      evenBase,
      feePP,
      electricPP,
      waterPP,
      utilPP,
      evenApt,
      evenAllIn,
      otherSave,
      gap,
      masterBase,
      otherBase,
      masterApt,
      otherApt,
      masterAllIn,
      otherAllIn,
      freeAptPP,
      freeAllInPP,
      paidMos,
      evenAvgApt,
      masterAvgApt,
      otherAvgApt,
      evenAvgAllIn,
      masterAvgAllIn,
      otherAvgAllIn,
      janRent,
      janFees,
      activeExtraFee,
      wholeMoveIn,
      evenMoveIn,
      proratedMasterMoveIn,
      proratedOtherMoveIn,
      masterMoveIn,
      otherMoveIn
    };
  }

  function syncInputs() {
    $("masterExtraSlider").value = Math.min(150, state.extra);
    $("masterExtraInput").value = state.extra;
    $("toggleUtilities").checked = state.includeUtilities;
    $("toggleAutopay").checked = state.autopay;
    $("toggleDisneyWaiver").checked = state.disneyWaiver;
    $("toggleProportionalMoveIn").checked = state.proportionalMoveIn;

    $("inputElectric").value = state.electricEst;
    $("inputWater").value = state.waterEst;
    $("inputBaseRent").value = state.baseRent;
    $("inputFees").value = state.fees;
    $("inputAutopayAmt").value = state.autopayDiscount;
    $("inputFreeMonths").value = state.freeMonths;

    $("nameMaster").value = state.nameMaster;
    $("nameRm1").value = state.nameRm1;
    $("nameRm2").value = state.nameRm2;
  }

  function render(syncUrl = false) {
    const s = state;
    const c = compute(s);
    calc = c;

    const showUtil = s.includeUtilities;
    const isEven = s.extra === 0;

    // Shared note banner
    if (s.notes) {
      $("sharedNoteBanner").classList.remove("hidden");
      $("sharedNoteText").textContent = s.notes;
    } else {
      $("sharedNoteBanner").classList.add("hidden");
    }

    // Show/hide manual utilities panel & update per-person hints
    $("manualUtilitiesPanel").classList.toggle("hidden", !showUtil);
    $("electricPerPerson").textContent = `${fmt(c.electricPP)} / person`;
    $("waterPerPerson").textContent = `${fmt(c.waterPP)} / person`;
    $("utilTotalBadge").textContent = `${fmt(c.utilPP)}/person`;

    // Escalating funny banner
    const funny = getFunnyMessage(s.extra);
    const funnyEl = $("funnyBanner");
    if (funny) {
      funnyEl.className = `funny-banner ${funny.tier}`;
      $("funnyEmoji").textContent = funny.emoji;
      $("funnyText").textContent = funny.text;
    } else {
      funnyEl.className = "funny-banner hidden";
    }

    // Slider pill & plain-English summary
    const pill = $("sliderPill");
    if (isEven) {
      pill.textContent = "Even 3-Way Split";
      pill.className = "pill pill-green";
    } else if (s.extra > 60) {
      pill.textContent = `Master +${fmt(s.extra)}/mo 😅`;
      pill.className = "pill pill-warn";
    } else {
      pill.textContent = `Master +${fmt(s.extra)}/mo`;
      pill.className = "pill pill-purple";
    }

    $("sliderPlainSummary").textContent = isEven
      ? `Everyone pays the exact same amount: ${fmt(showUtil ? c.evenAllIn : c.evenApt)}/mo.`
      : `${s.nameMaster} pays ${fmt(s.extra)} more than an even split → ${s.nameRm1} & ${s.nameRm2} each pay ${fmt(c.otherSave)} less (${fmt(c.gap)}/mo difference between rooms).`;

    document.querySelectorAll(".preset-btn").forEach((btn) => {
      btn.classList.toggle("active", Number(btn.dataset.extra) === s.extra);
    });

    // Visual stacked bar
    const mVal = showUtil ? c.masterAllIn : c.masterApt;
    const oVal = showUtil ? c.otherAllIn : c.otherApt;
    const totalBar = showUtil ? c.wholeAllIn : c.wholeApt;
    const mPct = totalBar > 0 ? (mVal / totalBar) * 100 : 33.34;
    const oPct = totalBar > 0 ? (oVal / totalBar) * 100 : 33.33;

    $("barMaster").style.width = `${mPct}%`;
    $("barRm1").style.width = `${oPct}%`;
    $("barRm2").style.width = `${oPct}%`;

    $("barMaster").textContent = `${mPct.toFixed(0)}%`;
    $("barRm1").textContent = `${oPct.toFixed(0)}%`;
    $("barRm2").textContent = `${oPct.toFixed(0)}%`;

    $("barLabelMaster").textContent = `${s.nameMaster} ${fmt(mVal)}`;
    $("barLabelRm1").textContent = `${s.nameRm1} ${fmt(oVal)}`;
    $("barLabelRm2").textContent = `${s.nameRm2} ${fmt(oVal)}`;

    // Card 1: Master
    $("titleMaster").textContent = s.nameMaster;
    const badgeM = $("badgeMaster");
    badgeM.textContent = isEven ? "Even Split" : `+${fmt(s.extra)} vs even`;
    badgeM.className = `delta-tag ${isEven ? "tag-even" : "tag-up"}`;

    $("mainLabelMaster").textContent = showUtil
      ? "Normal Month (w/ Utilities)"
      : "Paid to Apartment (Normal Month)";
    $("mainValMaster").textContent = fmt(mVal);
    $("mainSubMaster").textContent = showUtil
      ? `${fmt(c.masterApt)} to apt + ${fmt(c.utilPP)} utilities`
      : `${fmt(c.masterBase)} base rent + ${fmt(c.feePP)} fees`;
    $("avgValMaster").textContent = `${fmt(showUtil ? c.masterAvgAllIn : c.masterAvgApt)}/mo`;
    $("moveInValMaster").textContent = fmt(c.masterMoveIn);

    // Card 2: Other Two Roommates (Each)
    $("titleOthers").textContent = `${s.nameRm1} & ${s.nameRm2}`;
    const badgeO = $("badgeOthers");
    badgeO.textContent = isEven ? "Even Split" : `-${fmt(c.otherSave)} each`;
    badgeO.className = `delta-tag ${isEven ? "tag-even" : "tag-down"}`;

    $("mainLabelOthers").textContent = showUtil
      ? "Normal Month (w/ Utilities)"
      : "Paid to Apartment (Normal Month)";
    $("mainValOthers").textContent = fmt(oVal);
    $("mainSubOthers").textContent = showUtil
      ? `${fmt(c.otherApt)} to apt + ${fmt(c.utilPP)} utilities`
      : `${fmt(c.otherBase)} base rent + ${fmt(c.feePP)} fees`;
    $("avgValOthers").textContent = `${fmt(showUtil ? c.otherAvgAllIn : c.otherAvgApt)}/mo`;
    $("moveInValOthers").textContent = fmt(c.otherMoveIn);

    // Jan 9 Move-In Suggestion Card
    const miPill = $("moveInStatusPill");
    const miToggleLabel = $("moveInToggleLabel");
    miToggleLabel.textContent = `Have ${s.nameMaster} pay a little more on move-in too`;

    if (s.extra === 0) {
      miPill.textContent = "Split Evenly";
      miPill.className = "pill pill-green";
      $("moveInSuggestionText").textContent =
        `Move-in is split evenly at ${fmt(c.evenMoveIn)} each (${fmt(c.wholeMoveIn)} total${s.disneyWaiver ? " w/ $175 Disney fee waived" : ""}).`;
    } else if (!s.proportionalMoveIn) {
      miPill.textContent = "Split Evenly (Suggested)";
      miPill.className = "pill pill-green";
      $("moveInSuggestionText").textContent =
        `Suggested: Split Jan 9 move-in evenly (${fmt(c.evenMoveIn)} each) since that's fair — but ${s.nameMaster} can also pay a little more (${fmt(c.proratedMasterMoveIn)} vs. ${fmt(c.proratedOtherMoveIn)} each) if it makes you guys feel better!`;
    } else {
      miPill.textContent = `${s.nameMaster} Pays Extra`;
      miPill.className = "pill pill-purple";
      $("moveInSuggestionText").textContent =
        `${s.nameMaster} pays ${fmt(c.proratedMasterMoveIn)} and ${s.nameRm1} & ${s.nameRm2} pay ${fmt(c.proratedOtherMoveIn)} each (or uncheck below to split move-in evenly at ${fmt(c.evenMoveIn)} each).`;
    }

    // Key Numbers at a Glance
    $("evenBaselineVal").textContent = `${fmt(showUtil ? c.evenAllIn : c.evenApt)}/ea`;
    $("evenBaselineSub").textContent = showUtil
      ? `${fmt(c.evenApt)} to apt + ${fmt(c.utilPP)} utilities`
      : `${fmt(c.evenBase)} base rent + ${fmt(c.feePP)} fees`;

    $("freeMonthsVal").textContent = `${fmt(showUtil ? c.freeAllInPP : c.freeAptPP)}/ea`;
    $("freeMonthsSub").textContent = showUtil
      ? `Base rent is $0 — just ${fmt(c.freeAptPP)} fees + ${fmt(c.utilPP)} utilities`
      : `Base rent is $0 — just ${fmt(c.freeAptPP)} apartment fees each`;

    $("wholeBillVal").textContent = fmt(totalBar);
    $("wholeBillSub").textContent = showUtil
      ? `${fmt(c.wholeApt)} apartment bill + ${fmt(c.wholeUtil)} utilities`
      : s.autopay
      ? `${fmt(s.baseRent)} rent + ${fmt(s.fees)} fees - ${fmt(c.activeDiscount)} autopay`
      : `${fmt(s.baseRent)} base rent + ${fmt(s.fees)} monthly fees`;

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
    } catch (_) {}

    if (syncUrl) {
      scheduleUrlSync();
    }
  }

  // Help (?) explanations with live math
  function getHelp(key) {
    const s = state;
    const c = calc || compute(s);
    const showUtil = s.includeUtilities;

    const helpMap = {
      slider: {
        title: "How the Slider Works",
        desc:
          "Moving the slider only shifts the base rent. Monthly apartment fees and utilities (electric & water) stay split evenly 3 ways because everyone uses them equally.",
        math:
          `Even base rent: ${fmt(s.baseRent)} ÷ 3 = ${fmt(c.evenBase)}\n` +
          `${s.nameMaster}: ${fmt(c.evenBase)} + ${fmt(s.extra)} = ${fmt(c.masterBase)}\n` +
          `${s.nameRm1} & ${s.nameRm2}: ${fmt(c.evenBase)} - ${fmt(c.otherSave)} = ${fmt(c.otherBase)} each`
      },
      utilities: {
        title: "Manual Electric & Water (Split Evenly)",
        desc:
          "Type your real or estimated monthly electric and water/sewer bills for the whole apartment. Because one person uses the same amount of water and electricity whether they have a private or shared bathroom, both bills split evenly 3 ways.",
        math:
          `Electric: ${fmt(s.electricEst)} ÷ 3 = ${fmt(c.electricPP)}/person\n` +
          `Water & Sewer: ${fmt(s.waterEst)} ÷ 3 = ${fmt(c.waterPP)}/person\n` +
          `Combined: ${fmt(c.wholeUtil)} ÷ 3 = ${fmt(c.utilPP)}/person`
      },
      autopay: {
        title: "Autopay Discount (-$20/mo)",
        desc:
          "The lease quote gives $20/month off the apartment bill if recurring autopay is turned on, saving $6.67 per person each month.",
        math:
          `Without autopay: ${fmt(s.baseRent + s.fees)}/mo (${fmt((s.baseRent + s.fees) / 3)} even)\n` +
          `With autopay: ${fmt(s.baseRent + s.fees - s.autopayDiscount)}/mo (${fmt((s.baseRent + s.fees - s.autopayDiscount) / 3)} even)`
      },
      "main-master": {
        title: `${s.nameMaster}'s Monthly Total`,
        desc: showUtil
          ? "Total on a normal month (apartment payment + 1/3 of electric & water)."
          : "Amount paid directly to the apartment on the 10 normal (non-free) months.",
        math:
          `Base rent share: ${fmt(c.masterBase)}\n` +
          `Apartment fees (1/3): ${fmt(c.feePP)}\n` +
          `Paid to apartment: ${fmt(c.masterApt)}` +
          (showUtil ? `\n+ Utilities (1/3): ${fmt(c.utilPP)}\nTotal: ${fmt(c.masterAllIn)}/mo` : "")
      },
      "main-others": {
        title: `${s.nameRm1} & ${s.nameRm2}'s Monthly Total (Each)`,
        desc: showUtil
          ? "Each roommate's total on a normal month after taking half of the master suite's extra payment off their rent."
          : "Amount each roommate pays directly to the apartment on the 10 normal months.",
        math:
          `Base rent share: ${fmt(c.otherBase)}\n` +
          `Apartment fees (1/3): ${fmt(c.feePP)}\n` +
          `Paid to apartment: ${fmt(c.otherApt)}` +
          (showUtil ? `\n+ Utilities (1/3): ${fmt(c.utilPP)}\nTotal: ${fmt(c.otherAllIn)}/mo` : "")
      },
      "avg-master": {
        title: `${s.nameMaster}'s 12-Month True Average`,
        desc:
          `Because base rent is $0 for ${s.freeMonths} free month(s) (Feb & Mar), your true average monthly cost over the whole year is lower than a normal month.`,
        math:
          `${c.paidMos} paid mos × ${fmt(c.masterBase)} + 12 mos × ${fmt(c.feePP)} fees\n` +
          `÷ 12 months = ${fmt(c.masterAvgApt)}/mo (apt only)` +
          (showUtil ? `\n+ ${fmt(c.utilPP)} utilities = ${fmt(c.masterAvgAllIn)}/mo` : "")
      },
      "avg-others": {
        title: `${s.nameRm1} & ${s.nameRm2}'s 12-Month Average (Each)`,
        desc:
          `True monthly average across all 12 months once the ${s.freeMonths} free base-rent month(s) are factored in.`,
        math:
          `${c.paidMos} paid mos × ${fmt(c.otherBase)} + 12 mos × ${fmt(c.feePP)} fees\n` +
          `÷ 12 months = ${fmt(c.otherAvgApt)}/mo (apt only)` +
          (showUtil ? `\n+ ${fmt(c.utilPP)} utilities = ${fmt(c.otherAvgAllIn)}/mo` : "")
      },
      "movein-master": {
        title: `${s.nameMaster}'s Jan 9 Move-In`,
        desc:
          `Covers prorated rent & fees for Jan 9–Jan 31 (23 of 31 days). Separate $${RESERVATION_FEE} total reservation fee is due at approval. Default is split evenly, or toggle on the Jan 9 card to prorate.`,
        math: s.proportionalMoveIn && s.extra > 0
          ? `Prorated Jan rent (1/3): ${fmt(c.janRent / 3)}\n` +
            `Prorated master extra (23/31 × ${fmt(s.extra)}): +${fmt(s.extra * PRORATE)}\n` +
            `Prorated fees${c.activeExtraFee ? " + $175 fee" : ""} (1/3): ${fmt((c.janFees + c.activeExtraFee) / 3)}\n` +
            `Total due Jan 9: ${fmt(c.masterMoveIn)}`
          : `Whole move-in (${fmt(c.wholeMoveIn)}) ÷ 3 = ${fmt(c.evenMoveIn)} (split evenly)`
      },
      "movein-others": {
        title: `${s.nameRm1} & ${s.nameRm2}'s Jan 9 Move-In (Each)`,
        desc: "Prorated charges for Jan 9–Jan 31 (23 of 31 days). Default is split evenly, or toggle on the Jan 9 card to prorate.",
        math: s.proportionalMoveIn && s.extra > 0
          ? `Prorated Jan rent (1/3): ${fmt(c.janRent / 3)}\n` +
            `Prorated roommate savings: -${fmt((s.extra * PRORATE) / 2)}\n` +
            `Prorated fees${c.activeExtraFee ? " + $175 fee" : ""} (1/3): ${fmt((c.janFees + c.activeExtraFee) / 3)}\n` +
            `Total due Jan 9: ${fmt(c.otherMoveIn)}`
          : `Whole move-in (${fmt(c.wholeMoveIn)}) ÷ 3 = ${fmt(c.evenMoveIn)} (split evenly)`
      },
      "movein-mode": {
        title: "Jan 9 Move-In Split Options",
        desc:
          "Splitting upfront move-in costs evenly 3 ways is standard and fair, but toggling this on prorates the master extra across the 23 days of January (Jan 9–31) so the master pays a little more upfront too.",
        math:
          `Even split: ${fmt(c.evenMoveIn)} each\n` +
          `Prorated split: ${s.nameMaster} ${fmt(c.proratedMasterMoveIn)} | ${s.nameRm1} & ${s.nameRm2} ${fmt(c.proratedOtherMoveIn)} each`
      },
      "even-baseline": {
        title: "Even 3-Way Baseline",
        desc: "What every roommate pays per month if the entire apartment is split straight down the middle with no extra charge for the master.",
        math:
          `Base rent ÷ 3: ${fmt(c.evenBase)}\n` +
          `Fees ÷ 3: ${fmt(c.feePP)}\n` +
          `Paid to apt: ${fmt(c.evenApt)}/mo\n` +
          `With utilities (+${fmt(c.utilPP)}): ${fmt(c.evenAllIn)}/mo`
      },
      "free-months": {
        title: "Feb & March (Free Base-Rent Months)",
        desc: "Base rent ($2,045) is waived in February and March. Everyone pays the exact same amount those two months: 1/3 of monthly apartment fees plus 1/3 of electric & water.",
        math:
          `Base rent: $0.00\n` +
          `Apartment fees (1/3): ${fmt(c.freeAptPP)}\n` +
          `Utilities (1/3): ${fmt(c.utilPP)}\n` +
          `Total per person: ${fmt(c.freeAllInPP)}/mo`
      },
      "whole-bill": {
        title: "Whole Apartment Monthly Total",
        desc: "Combined monthly cost for the entire 3-bedroom apartment before splitting 3 ways.",
        math:
          `Base rent: ${fmt(s.baseRent)}\n` +
          `Monthly fees ($12 liability + $168 cable/internet/trash bundle + $3 admin): ${fmt(s.fees)}\n` +
          `Autopay discount: -${fmt(c.activeDiscount)}\n` +
          `Apartment bill: ${fmt(c.wholeApt)}` +
          (showUtil ? `\n+ Electric & water: ${fmt(c.wholeUtil)}\nAll-in total: ${fmt(c.wholeAllIn)}/mo` : "")
      },
      "edit-electric": {
        title: "Manual Electric Bill (Whole Apartment)",
        desc: "Enter the monthly electric bill for the whole apartment (default $145 estimate). Split evenly 3 ways.",
        math: `${fmt(s.electricEst)}/mo ÷ 3 = ${fmt(c.electricPP)} per person`
      },
      "edit-water": {
        title: "Manual Water & Sewer Bill (Whole Apartment)",
        desc: "Enter the monthly water & sewer bill for the whole apartment (default $80 estimate). One person uses the same water whether using a private or shared bathroom, so it splits evenly 3 ways.",
        math: `${fmt(s.waterEst)}/mo ÷ 3 = ${fmt(c.waterPP)} per person`
      },
      "edit-fees": {
        title: "Mandatory Monthly Apartment Fees",
        desc: "From the quote: $12 Resident Liability + $168 Community Services Bundle (cable TV, internet, trash, pest control, smart home, concierge) + $3 Billing Admin = $183/mo.",
        math: `${fmt(s.fees)}/mo total → ${fmt(s.fees / 3)} per person (before autopay)`
      },
      "disney-waiver": {
        title: "$175 Move-In Fee Waiver",
        desc: "The quote crossed out the $175 move-in fee for Disney Cast Members. Uncheck to see move-in totals if the fee is charged.",
        math:
          `Waived: ${fmt(c.janRent + c.janFees)} total (${fmt((c.janRent + c.janFees) / 3)} even)\n` +
          `Not waived: ${fmt(c.janRent + c.janFees + MOVEIN_EXTRA_FEE)} total (${fmt((c.janRent + c.janFees + MOVEIN_EXTRA_FEE) / 3)} even)`
      }
    };

    return helpMap[key] || { title: "Info", desc: "All numbers update live.", math: "" };
  }

  // Export & Import helpers
  function refreshExportFields() {
    $("exportCodeBox").value = encodeCompact(state);
    $("exportLinkBox").value = getShareUrl();
    $("localFileWarning").classList.toggle("hidden", window.location.protocol !== "file:");
  }

  function parseImportedPayload(raw) {
    const text = raw.trim();
    if (!text) throw new Error("Empty input");

    const hashIdx = text.indexOf("#");
    const fragment = hashIdx !== -1 ? text.slice(hashIdx + 1) : text;

    if (fragment.startsWith("s=")) {
      return decodeBase64(fragment.slice(2));
    }

    if (text.startsWith("{")) {
      return JSON.parse(text);
    }

    const compact = decodeCompact(fragment);
    if (compact) return compact;

    return decodeBase64(fragment);
  }

  function loadFromHash() {
    const hash = window.location.hash.slice(1);
    if (!hash) return false;
    try {
      const parsed = parseImportedPayload(hash);
      if (!parsed || typeof parsed !== "object") return false;
      state = sanitizeState(parsed);
      syncInputs();
      render(false);
      return true;
    } catch (_) {
      return false;
    }
  }

  function importFromText(raw) {
    const parsed = parseImportedPayload(raw);
    if (!parsed || typeof parsed !== "object") throw new Error("Invalid data");
    state = sanitizeState(parsed);
    syncInputs();
    render(true);
    closeModal("importModal");
    showToast("Roommate numbers loaded!");
  }

  function buildDiscordText() {
    const s = state;
    const c = calc || compute(s);
    const ap = s.autopay ? ` (incl. -$${s.autopayDiscount} autopay)` : "";

    const lines = [
      `**Rent Split Breakdown (${fmt(c.wholeApt)}/mo apt bill${ap})**`,
      ``,
      `**Even 3-Way Split:**`,
      `• Everyone: **${fmt(c.evenApt)}/mo** to apt (~**${fmt(c.evenAllIn)}/mo** w/ utilities)`,
      ``
    ];

    if (s.extra > 0) {
      lines.push(
        `**Master Room Split (${s.nameMaster} +${fmt(s.extra)} → ${s.nameRm1} & ${s.nameRm2} -${fmt(c.otherSave)} each):**`,
        `• **${s.nameMaster}:** **${fmt(c.masterApt)}/mo** to apt (~**${fmt(c.masterAllIn)}/mo** w/ utilities | **${fmt(c.masterAvgAllIn)}/mo** 12-mo avg)`,
        `• **${s.nameRm1} & ${s.nameRm2} (each):** **${fmt(c.otherApt)}/mo** to apt (~**${fmt(c.otherAllIn)}/mo** w/ utilities | **${fmt(c.otherAvgAllIn)}/mo** 12-mo avg)`,
        ``
      );
    }

    const moveInLine =
      s.extra > 0 && !s.proportionalMoveIn
        ? `• **Jan 9 Move-In:** Suggested to split evenly (**${fmt(c.evenMoveIn)} each**) since that's fair, though ${s.nameMaster} can also pay a little more (**${fmt(c.proratedMasterMoveIn)}** vs. **${fmt(c.proratedOtherMoveIn)} each**) if it makes you guys feel better!`
        : s.extra > 0
        ? `• **Jan 9 Move-In:** **${s.nameMaster} ${fmt(c.proratedMasterMoveIn)}** | **${s.nameRm1} & ${s.nameRm2} ${fmt(c.proratedOtherMoveIn)} each** (or **${fmt(c.evenMoveIn)} each** if split evenly)`
        : `• **Jan 9 Move-In:** **${fmt(c.evenMoveIn)} each** (split evenly)`;

    lines.push(
      `**Shared Evenly 3 Ways:**`,
      `• **Electric & Water:** ${fmt(c.utilPP)}/person (${fmt(s.electricEst)} electric + ${fmt(s.waterEst)} water)`,
      `• **Feb & Mar (${s.freeMonths} free rent mos):** **${fmt(c.freeAptPP)}/ea** to apt (**${fmt(c.freeAllInPP)}/ea** w/ utilities)`,
      moveInLine
    );

    if (s.notes) lines.push(``, `*Note: ${s.notes}*`);

    // Automatically attach clickable calculator link with Discord embed preview when hosted
    if (window.location.protocol !== "file:") {
      lines.push(``, `Adjust & share back: [Apartment Rent Calculator](${getShareUrl()})`);
    }

    return lines.join("\n");
  }

  function openModal(id) {
    $(id).classList.remove("hidden");
  }

  function closeModal(id) {
    $(id).classList.add("hidden");
  }

  function showToast(msg) {
    const t = $("toast");
    t.textContent = msg;
    t.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.add("hidden"), 2500);
  }

  async function copyToClipboard(text, msg) {
    try {
      await navigator.clipboard.writeText(text);
    } catch (_) {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    showToast(msg);
  }

  function bindEvents() {
    window.addEventListener("hashchange", () => {
      if (loadFromHash()) showToast("Loaded shared scenario!");
    });

    // Slider & numeric input
    $("masterExtraSlider").addEventListener("input", (e) => {
      state.extra = Number(e.target.value);
      $("masterExtraInput").value = state.extra;
      render(true);
    });

    $("masterExtraInput").addEventListener("input", (e) => {
      state.extra = Math.max(0, Math.min(500, Number(e.target.value) || 0));
      $("masterExtraSlider").value = Math.min(150, state.extra);
      render(true);
    });

    // Presets
    document.querySelectorAll(".preset-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.extra = Number(btn.dataset.extra);
        syncInputs();
        render(true);
      });
    });

    // Switches
    $("toggleUtilities").addEventListener("change", (e) => {
      state.includeUtilities = e.target.checked;
      render(true);
    });

    $("toggleAutopay").addEventListener("change", (e) => {
      state.autopay = e.target.checked;
      render(true);
    });

    $("toggleDisneyWaiver").addEventListener("change", (e) => {
      state.disneyWaiver = e.target.checked;
      render(true);
    });

    $("toggleProportionalMoveIn").addEventListener("change", (e) => {
      state.proportionalMoveIn = e.target.checked;
      render(true);
    });

    // Manual utilities, quote & name inputs
    const bindInput = (id, key, isNum = true) => {
      $(id).addEventListener("input", (e) => {
        state[key] = isNum
          ? Math.max(0, Number(e.target.value) || 0)
          : e.target.value.trim() || DEFAULTS[key];
        render(true);
      });
    };

    bindInput("inputElectric", "electricEst");
    bindInput("inputWater", "waterEst");
    bindInput("inputBaseRent", "baseRent");
    bindInput("inputFees", "fees");
    bindInput("inputAutopayAmt", "autopayDiscount");
    bindInput("inputFreeMonths", "freeMonths");
    bindInput("nameMaster", "nameMaster", false);
    bindInput("nameRm1", "nameRm1", false);
    bindInput("nameRm2", "nameRm2", false);

    // Reset
    $("btnResetDefaults").addEventListener("click", () => {
      clearTimeout(hashSyncTimer);
      state = { ...DEFAULTS };
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch (_) {}
      if (window.location.hash) {
        history.replaceState(null, "", window.location.pathname + window.location.search);
      }
      syncInputs();
      render(false);
      showToast("Reset to default numbers");
    });

    // Share / Export modal
    $("btnOpenExport").addEventListener("click", () => {
      $("exportNoteInput").value = state.notes;
      refreshExportFields();
      openModal("exportModal");
    });

    $("exportNoteInput").addEventListener("input", (e) => {
      state.notes = e.target.value.trim().slice(0, 200);
      render(true);
      refreshExportFields();
    });

    $("btnCopyCode").addEventListener("click", () => {
      copyToClipboard($("exportCodeBox").value, "Share code copied!");
    });

    $("btnCopyLink").addEventListener("click", () => {
      copyToClipboard($("exportLinkBox").value, "Share link copied!");
    });

    $("btnDownloadJson").addEventListener("click", () => {
      const json = JSON.stringify({ v: 6, ...state }, null, 2);
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "rent-split.json";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast("Saved rent-split.json");
    });

    // Import modal
    $("btnOpenImport").addEventListener("click", () => {
      $("importInputBox").value = "";
      $("importError").classList.add("hidden");
      openModal("importModal");
    });

    $("btnLoadImport").addEventListener("click", () => {
      try {
        $("importError").classList.add("hidden");
        importFromText($("importInputBox").value);
      } catch (_) {
        $("importError").textContent = "Couldn't read that code or link. Make sure the whole thing was copied.";
        $("importError").classList.remove("hidden");
      }
    });

    $("importFileInput").addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          $("importError").classList.add("hidden");
          importFromText(String(reader.result || ""));
        } catch (_) {
          $("importError").textContent = "That file isn't a valid rent split export.";
          $("importError").classList.remove("hidden");
        }
        e.target.value = "";
      };
      reader.readAsText(file);
    });

    // Copy for Discord
    $("btnCopyDiscord").addEventListener("click", () => {
      copyToClipboard(buildDiscordText(), "Copied summary + link for Discord!");
    });

    // Help (?) bubbles & modal closing
    document.addEventListener("click", (e) => {
      const help = e.target.closest(".help-btn");
      if (help) {
        e.preventDefault();
        e.stopPropagation();
        const info = getHelp(help.dataset.help);
        $("helpTitle").textContent = info.title;
        $("helpDesc").textContent = info.desc;
        $("helpMath").textContent = info.math;
        $("helpMath").classList.toggle("hidden", !info.math);
        openModal("helpModal");
        return;
      }

      const closeBtn = e.target.closest("[data-close]");
      if (closeBtn) {
        closeModal(closeBtn.dataset.close);
        return;
      }

      if (e.target.classList.contains("modal-backdrop")) {
        e.target.classList.add("hidden");
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        ["helpModal", "exportModal", "importModal"].forEach(closeModal);
      }
    });
  }

  function init() {
    const fromLink = loadFromHash();

    if (!fromLink) {
      try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved) state = sanitizeState(JSON.parse(saved));
      } catch (_) {}
      syncInputs();
      render(false);
    }

    bindEvents();

    if (fromLink) showToast("Loaded shared scenario!");
  }

  init();
})();