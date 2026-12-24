// Owner pages for Open Camping DB. No libraries and no trackers: this script
// only reads the forms and posts them to the intake named in config.js.
(function () {
  "use strict";

  var config = window.OCDB_CONFIG || {};
  var DEVICE_KEY = "ocdb.owner.device";
  var BOOLEAN_FACTS = ["fee", "power", "tents", "caravans", "toilets", "showers", "drinking_water", "dump_station"];

  function randomUUID() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") return window.crypto.randomUUID();
    var bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    var hex = Array.prototype.map
      .call(bytes, function (b) {
        return (b < 16 ? "0" : "") + b.toString(16);
      })
      .join("");
    return hex.slice(0, 8) + "-" + hex.slice(8, 12) + "-" + hex.slice(12, 16) + "-" + hex.slice(16, 20) + "-" + hex.slice(20);
  }

  // A random id for this browser, used only for the daily limit.
  function deviceId() {
    try {
      var existing = window.localStorage.getItem(DEVICE_KEY);
      if (existing) return existing;
      var id = randomUUID();
      window.localStorage.setItem(DEVICE_KEY, id);
      return id;
    } catch (e) {
      return randomUUID();
    }
  }

  function value(form, name) {
    var el = form.elements.namedItem(name);
    return el && typeof el.value === "string" ? el.value.trim() : "";
  }

  function checked(form, name) {
    var el = form.elements.namedItem(name);
    return Boolean(el && el.checked);
  }

  function number(form, name) {
    var text = value(form, name);
    return text === "" ? NaN : Number(text);
  }

  // A web address as people type it: "www.example.com.au" and "http://..." become https.
  function webAddress(text) {
    if (!text) return text;
    if (/^https?:/i.test(text)) return "https://" + text.replace(/^https?:\/*/i, "");
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) return text;
    return "https://" + text.replace(/^\/+/, "");
  }

  // Facts from the select boxes. "" means not given (or no change).
  function facts(form) {
    var out = {};
    BOOLEAN_FACTS.forEach(function (name) {
      var v = value(form, "fact_" + name);
      if (v === "yes") out[name] = true;
      if (v === "no") out[name] = false;
    });
    ["pets", "entry"].forEach(function (name) {
      var v = value(form, "fact_" + name);
      if (v) out[name] = v;
    });
    ["max_stay", "opening_hours", "phone", "website", "booking_url"].forEach(function (name) {
      var v = value(form, "fact_" + name);
      if (v) out[name] = v;
    });
    return out;
  }

  function base(form, type) {
    return {
      type: type,
      device: deviceId(),
      app_version: config.appVersion || "owner-page-1.0.0",
      terms_accepted: checked(form, "terms"),
    };
  }

  function location(form) {
    var lat = number(form, "lat");
    var lon = number(form, "lon");
    if (isNaN(lat) && isNaN(lon)) return undefined;
    return { lat: lat, lon: lon };
  }

  var builders = {
    claim: function (form) {
      var body = base(form, "owner_claim");
      body.place = value(form, "place");
      body.owner = { name: value(form, "owner_name"), email: value(form, "owner_email") };
      body.claim = { proof_url: webAddress(value(form, "proof_url")) };
      return body;
    },
    list: function (form) {
      var body = base(form, "owner_listing");
      body.place = null;
      body.location = location(form);
      body.owner = { name: value(form, "owner_name"), email: value(form, "owner_email") };
      body.claim = { proof_url: webAddress(value(form, "proof_url")) };
      body.listing = { name: value(form, "listing_name"), facts: facts(form) };
      var description = value(form, "description");
      if (description) body.listing.description = description;
      return body;
    },
    update: function (form) {
      var body = base(form, "owner_update");
      body.place = value(form, "place");
      body.token = value(form, "token");
      var update = {};
      var f = facts(form);
      if (Object.keys(f).length) update.facts = f;
      if (checked(form, "remove_description")) update.description = "";
      else if (value(form, "description")) update.description = value(form, "description");
      var status = value(form, "status");
      if (status) update.status = status;
      if (status === "temporarily_closed") update.reopens = value(form, "reopens");
      if (value(form, "new_name")) update.name = value(form, "new_name");
      var loc = location(form);
      if (loc) update.location = loc;
      body.update = update;
      return body;
    },
  };

  function clear(el) {
    while (el.firstChild) el.removeChild(el.firstChild);
  }

  function add(parent, tag, text, className) {
    var el = document.createElement(tag);
    if (text) el.textContent = text;
    if (className) el.className = className;
    parent.appendChild(el);
    return el;
  }

  // The intake names fields the way apps send them. These are the same problems in plain words.
  var PLAIN_ERRORS = [
    ["claim.proof_url ", "Check your website address. It must be a public page, such as https://www.example.com.au"],
    ["owner.name ", "Please enter your name."],
    ["owner.email ", "Check your email address."],
    ["listing.name ", "Check the name guests will see. It can be up to 100 characters."],
    ["listing.description must not hold ", "Take phone numbers, email addresses and links out of the description. Put them in the booking fields."],
    ["listing.facts needs ", "Give a booking page or a booking phone number."],
    ["listing.facts.booking_url ", "Check your booking page. It must start with https://"],
    ["listing.facts.phone ", "Check your booking phone number."],
    ["location is required", "Give the latitude and longitude of the spot where guests stay."],
    ["location must ", "Give both the latitude and the longitude."],
    ["location.lat ", "Check the latitude. It is a number such as -36.851234."],
    ["location.lon ", "Check the longitude. It is a number such as 144.551234."],
  ];

  function plainError(detail) {
    var text = String(detail);
    for (var i = 0; i < PLAIN_ERRORS.length; i++) {
      if (text.indexOf(PLAIN_ERRORS[i][0]) === 0) return PLAIN_ERRORS[i][1];
    }
    return text;
  }

  function showErrors(status, title, details) {
    clear(status);
    var box = add(status, "div", "", "error");
    add(box, "p", title);
    if (details && details.length) {
      var list = add(box, "ul");
      details.forEach(function (d) {
        add(list, "li", d);
      });
    }
    box.setAttribute("tabindex", "-1");
    box.focus();
  }

  function selectText(el) {
    var range = document.createRange();
    range.selectNodeContents(el);
    var selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }

  function squash(text) {
    return String(text).replace(/\s+/g, "");
  }

  // Only the last thing copied is still on the clipboard, so only it says so.
  var copiedNotes = [];

  // A button that copies the text shown in source. onCopied runs once the whole
  // text is on the clipboard, whether the button or the reader's own copy put it there.
  function copyButton(parent, source, label, note, onCopied) {
    var button = add(parent, "button", label, "secondary");
    button.type = "button";
    var said = add(parent, "span", "", "copied");
    said.setAttribute("role", "status");
    copiedNotes.push(said);
    var done = function () {
      copiedNotes.forEach(function (other) {
        if (other !== said) other.textContent = "";
      });
      said.textContent = note;
      if (onCopied) onCopied();
    };
    // Without clipboard access, select the text so the reader can copy it.
    var fallback = function () {
      selectText(source);
      var copied = false;
      try {
        copied = document.execCommand("copy");
      } catch (e) {
        copied = false;
      }
      if (copied) done();
      else said.textContent = "Selected. Now copy it from your browser's menu.";
    };
    source.addEventListener("copy", function () {
      if (squash(window.getSelection()) === squash(source.textContent)) done();
      else said.textContent = "";
    });
    button.addEventListener("click", function () {
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(source.textContent).then(done, fallback);
      else fallback();
    });
  }

  // Most browsers ask before closing the page while the token is not marked as saved
  // or the code has not been copied.
  var unsaved = {};

  function warnBeforeLeaving(event) {
    if (!unsaved.token && !unsaved.code) return;
    event.preventDefault();
    event.returnValue = "";
  }

  // The last full day of the 7 days we look for the code, such as "Wednesday 30 December".
  function lastDay() {
    var day = new Date();
    day.setDate(day.getDate() + 6);
    // Words, not figures: 3/4 is a different day in other countries.
    return day.toLocaleDateString("en-AU", { weekday: "long", day: "numeric", month: "long" });
  }

  function parseUrl(text) {
    try {
      return new URL(text);
    } catch (e) {
      return null;
    }
  }

  function isFacebook(url) {
    return Boolean(url) && /(^|\.)(facebook\.com|fb\.com|fb\.me)$/i.test(url.hostname);
  }

  // What to send to whoever looks after the website. It never holds the token.
  function webPersonMessage(code, page, day) {
    return [
      "Hi,",
      "",
      "Please add this line inside the <head> of " + page,
      "",
      '<meta name="opencampingdb-claim" content="' + code + '">',
      "",
      "If you can't edit the <head>, put this code anywhere on the page as ordinary text instead: " + code,
      "",
      "Please have it live by " + day + ". It shows Open Camping DB that the place is ours. You can take it off once our claim is approved.",
      "",
      "More about it: https://opencampingdb.github.io/owners/",
      "",
      "Thank you",
    ].join("\n");
  }

  // A secret or code to copy whole: one tap selects all of it, and page translation leaves it alone.
  function copyText(parent, tag, text, className) {
    var el = add(parent, tag, text, className);
    el.setAttribute("translate", "no");
    return el;
  }

  // A ready message: shown, copied, or opened in the reader's email app. It never holds the token.
  function readyMessage(parent, to, subject, text, openLabel, copyLabel) {
    var message = copyText(parent, "div", text, "secret message");
    var actions = add(parent, "div", "", "actions");
    var email = add(actions, "a", openLabel, "button secondary");
    email.href = "mailto:" + to + "?subject=" + encodeURIComponent(subject) + "&body=" + encodeURIComponent(text.replace(/\n/g, "\r\n"));
    // In a new tab, so an email site that opens for the link never replaces this page.
    email.target = "_blank";
    email.rel = "noopener noreferrer";
    copyButton(actions, message, copyLabel, "Copied", function () {
      unsaved.code = false;
    });
  }

  function pageLink(parent, url, text) {
    if (!url || url.protocol !== "https:") return add(parent, "span", text);
    var link = add(parent, "a", text);
    link.href = url.href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    return link;
  }

  function steps(parent, items) {
    var list = add(parent, "ol");
    items.forEach(function (text) {
      add(list, "li", text);
    });
  }

  // Proof by email. The code is not a secret, so the address the email comes from is the proof.
  function emailSteps(box, answer, page, kind) {
    add(box, "h4", "Easiest: email us");
    add(box, "p", "Send this email from the address shown on your website, such as on its contact page. An address that is not on your website does not count. If your website shows no email address, use the other way below.");
    add(box, "p", "Before you send it, check that the From address is the one on your website. Never put your private token in an email.");
    var to = add(box, "p", "To: ");
    copyText(to, "strong", config.proofEmail);
    var subject = "Owner claim " + answer.code;
    copyText(add(box, "p", "Subject: "), "strong", subject);
    readyMessage(
      box,
      config.proofEmail,
      subject,
      ["Hi,", "", "I filled in the owner " + (kind === "list" ? "listing" : "claim") + " form on the Open Camping DB website myself, and I look after the place.", "", "Code: " + answer.code, "Reference: " + answer.id, "Website: " + page, "", "Thank you"].join("\n"),
      "Open this email",
      "Copy the message",
    );
    add(box, "p", "Send it within 7 days. A person checks emails after those 7 days, because we look for the code on your website first. We then write to the address on your website, with the name and email you gave us, to check it was you. Please answer that email. We never ask for your token.");
    add(box, "p", "Once your email is sent and your token is saved, you can close this page. If your browser asks whether you want to leave, that is fine.");
  }

  function websiteSteps(box, answer, page, day) {
    add(box, "h5", "If you look after the website yourself");
    steps(box, [
      "Open your website editor and go to that page.",
      "Paste the code near the top of the page as ordinary text, such as under the first paragraph. Small print is fine.",
      "Save or publish the page. Then open the link above and check you can see the code.",
    ]);
    add(box, "p", "Our check only reads text that is part of the page itself, not pictures, pop-ups, chat boxes or other add-ons. Do not use a comment or review, because we cannot accept those.");
    add(box, "p", "Not sure how? Send the message below to whoever built your website.");

    add(box, "h5", "If someone else looks after it");
    add(box, "p", "Send them this message. It does not include your private token.");
    readyMessage(box, "", "Please add a line to our website", webPersonMessage(answer.code, page, day), "Email this message", "Copy this message");
  }

  function facebookSteps(box) {
    steps(box, [
      "Open your Facebook page and edit its intro, the short text under the page's name.",
      "Paste the code into the intro and save it. The intro is short, so you may need to trim it first.",
      "Open your page in a private window, where you are not logged in, and check you can see the code.",
    ]);
    add(box, "p", "Do not put the code in a post, because our check cannot see posts. If you have a website, use that instead: send a new claim with your website's address, and you can prove it with one email.");
  }

  // Only the next steps stay on the page, so nobody sends the form twice.
  function hideForm(form, status) {
    var intro = document.getElementById("how-it-works");
    if (intro) intro.hidden = true;
    Array.prototype.forEach.call(form.children, function (el) {
      if (el !== status) el.hidden = true;
    });
  }

  function showClaimResult(status, answer, proofUrl, kind, place) {
    var url = parseUrl(proofUrl);
    var page = url ? url.href : proofUrl;
    var facebook = isFacebook(url);
    // A browser can hold an old config.js without the address: then only the website way shows.
    var byEmail = !facebook && Boolean(config.proofEmail);
    var day = lastDay();

    // Moving focus to the heading reads the steps, so the region need not read them all again.
    status.removeAttribute("role");
    status.setAttribute("aria-live", "off");
    clear(status);

    var box = add(status, "div", "", "ok next-steps");
    var title = add(box, "h2", (kind === "list" ? "We have your listing." : "We have your claim.") + " Now do these 2 steps");
    add(box, "p", "Keep this page open until you have saved your token and sent or copied the code. We cannot show the token or the code again, and we do not email them to you.");

    add(box, "h3", "Step 1. Save your private token");
    add(box, "p", "You need it to update your place later. Save it in a password manager or somewhere else safe. Treat it like a password: never put it on your website or send it to anyone, including us.");
    var token = copyText(box, "span", answer.token, "secret");
    copyButton(add(box, "div", "", "actions"), token, "Copy the token", "Copied. Now paste it somewhere safe.");
    var saved = add(box, "div", "", "check");
    var tick = add(saved, "input");
    tick.type = "checkbox";
    tick.id = "token-saved";
    add(saved, "label", "I have saved my token").htmlFor = "token-saved";
    tick.addEventListener("change", function () {
      unsaved.token = !tick.checked;
    });

    add(box, "h3", facebook ? "Step 2. Put this code on your Facebook page" : byEmail ? "Step 2. Show us the place is yours" : "Step 2. Put this code on your website");
    if (byEmail) {
      add(box, "p", "Choose one way. You do not need to do both.");
      emailSteps(box, answer, page, kind);
      add(box, "h4", "Quicker: put this code on your website");
    }
    add(box, "p", "Anyone may see the code, so it is safe on your page.");
    var code = copyText(box, "span", answer.code, "secret");
    copyButton(add(box, "div", "", "actions"), code, "Copy the code", "Copied", function () {
      unsaved.code = false;
    });
    var where = add(box, "p", "Put it on this page: ");
    pageLink(where, url, page);
    var when = add(box, "p", "Have it there by ");
    add(when, "strong", day);
    when.appendChild(document.createTextNode("."));
    add(box, "p", "If that link does not open, or shows a security warning, our check cannot read your page. Send the form again with an address that works.");
    if (facebook) facebookSteps(box);
    else websiteSteps(box, answer, page, day);

    add(box, "h3", "What happens next");
    add(box, "p", "We look for the code several times a day for 7 days. Once we find it, a person reviews your " + (kind === "list" ? "listing" : "claim") + ", usually within a few days." + (byEmail ? " If you emailed us instead, a person checks your email after those 7 days and writes back to you." : "") + " There is no automatic email when your place is approved.");
    add(box, "p", "Once your place shows as owner verified, use your token to update it. If you put the code on your page, leave it there until then.");
    var again = add(box, "p", "Wrong page, or not up in time? ");
    var link = add(again, "a", "Send the form again");
    link.href = kind === "list" ? "list.html" : "claim.html?place=" + encodeURIComponent(place);
    again.appendChild(document.createTextNode(" and use the new code and token."));
    add(box, "p", "Your reference is " + answer.id + ".");
    title.setAttribute("tabindex", "-1");
    title.focus();
  }

  function showUpdateResult(status, answer) {
    clear(status);
    var box = add(status, "div", "", "ok");
    add(box, "h2", "Update received");
    add(box, "p", "Most changes appear within a day. A new name or location is checked by a person first. Your reference is " + answer.id + ".");
    box.setAttribute("tabindex", "-1");
    box.focus();
  }

  // Once a claim is sent, the page holds a token that cannot be shown again.
  // Nothing may send the form a second time and replace it.
  var claimSent = false;

  function submit(form, kind) {
    if (claimSent) return;
    var status = document.getElementById("form-status");
    var button = form.querySelector("button[type=submit]");
    var body = builders[kind](form);
    if ((kind === "claim" || kind === "update") && !body.place) {
      showErrors(status, "Please find and choose your place.");
      return;
    }
    if (!body.terms_accepted) {
      showErrors(status, "Please tick the box to agree to the owner terms.");
      return;
    }
    if (!config.appKey || config.appKey.indexOf("REPLACE_") === 0) {
      showErrors(status, "This page is not set up yet. Please try again later.");
      return;
    }
    button.disabled = true;
    fetch(config.intake, {
      method: "POST",
      headers: { "content-type": "application/json", "x-app-key": config.appKey },
      body: JSON.stringify(body),
    })
      .then(function (res) {
        return res
          .json()
          .catch(function () {
            return {};
          })
          .then(function (answer) {
            if (res.status === 202) {
              if (kind === "update") showUpdateResult(status, answer);
              else if (answer.code && answer.token) {
                claimSent = true;
                unsaved.token = true;
                unsaved.code = true;
                window.addEventListener("beforeunload", warnBeforeLeaving);
                hideForm(form, status);
                try {
                  showClaimResult(status, answer, body.claim.proof_url, kind, body.place);
                } catch (e) {
                  status.setAttribute("translate", "no");
                  showErrors(status, "Your form was sent. Save these now, because we cannot show them again:", [
                    "Your private token, to update your place later: " + answer.token,
                    "The code to put on your website: " + answer.code,
                  ]);
                }
              } else {
                showErrors(status, "Your form was sent, but we could not show your code. Please send it again.");
                return;
              }
              form.reset();
              return;
            }
            if (res.status === 400) showErrors(status, "Please check these and try again:", (answer.details || []).map(plainError));
            else if (res.status === 429) showErrors(status, "You have sent 5 owner forms today. Please try again tomorrow.");
            else showErrors(status, "Something went wrong (" + res.status + "). Please try again in a few minutes.");
          });
      })
      .catch(function () {
        showErrors(status, "We could not reach Open Camping DB. Check your connection and try again.");
      })
      .then(function () {
        button.disabled = false;
      });
  }

  function useMyLocation(form) {
    var status = document.getElementById("location-status");
    if (!navigator.geolocation) {
      status.textContent = "This browser cannot share its location. Please type the latitude and longitude.";
      return;
    }
    status.textContent = "Finding your location...";
    navigator.geolocation.getCurrentPosition(
      function (pos) {
        form.elements.namedItem("lat").value = pos.coords.latitude.toFixed(6);
        form.elements.namedItem("lon").value = pos.coords.longitude.toFixed(6);
        status.textContent = "Location filled in. Check it is where guests stay, not just where you are now.";
      },
      function () {
        status.textContent = "We could not get your location. Please type the latitude and longitude.";
      },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  }

  // Kinds of place, in the words owners use.
  var KINDS = {
    campground: "Campground",
    paid_campground: "Paid campground",
    free_camp: "Free camp",
    national_park_campsite: "National park campsite",
    state_forest_campsite: "State forest campsite",
    caravan_park: "Caravan park",
    farm_stay: "Farm stay",
    showground: "Showground",
    rest_area: "Rest area",
    long_vehicle_parking: "Long vehicle parking",
    roofed_accommodation: "Cabins and rooms",
    backpacker_hostel: "Hostel",
    food_and_drink: "Food and drink",
    fuel: "Fuel",
    lpg_refill_swap: "LPG",
    mechanic: "Mechanic",
    dump_point: "Dump point",
    picnic_site: "Picnic area",
    information_centre: "Information centre",
  };

  function kindLabel(kind) {
    if (KINDS[kind]) return KINDS[kind];
    var words = String(kind || "").replace(/_/g, " ");
    return words.charAt(0).toUpperCase() + words.slice(1);
  }

  // The same words scripts/build_place_search.py files a name under.
  function searchWords(text) {
    return String(text)
      .normalize("NFKD")
      .replace(/[^\x00-\x7f]/g, "")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(function (w) {
        return w.length >= 2 || /^[0-9]$/.test(w);
      });
  }

  var searchFiles = {};

  // One file of the place search: every named place with a word starting with key.
  function searchFile(key) {
    if (!searchFiles[key]) {
      searchFiles[key] = fetch("search/" + key + ".json").then(function (res) {
        if (res.status === 404) return [];
        if (!res.ok) throw new Error(String(res.status));
        return res.json();
      });
      searchFiles[key].catch(function () {
        delete searchFiles[key];
      });
    }
    return searchFiles[key];
  }

  // Places whose name has a word starting with each word typed. The state
  // ("vic") and the postcode also count, so "sambell vic" finds Lake Sambell.
  function matches(entries, words) {
    return entries.filter(function (e) {
      var own = searchWords(e[1]);
      return words.every(function (w) {
        if (w === String(e[3]).toLowerCase() || (e[4] && String(e[4]).indexOf(w) === 0)) return true;
        return own.some(function (o) {
          return o.indexOf(w) === 0;
        });
      });
    });
  }

  function rank(list, words) {
    var typed = words.join(" ");
    return list
      .map(function (e) {
        var own = searchWords(e[1]).join(" ");
        var score = own === typed ? 0 : own.indexOf(typed) === 0 ? 1 : own.indexOf(words[0]) === 0 ? 2 : 3;
        return { e: e, score: score };
      })
      .sort(function (a, b) {
        return a.score - b.score || a.e[1].localeCompare(b.e[1]);
      })
      .map(function (x) {
        return x.e;
      });
  }

  var SHOWN = 25;
  var STATES = ["nsw", "vic", "qld", "sa", "wa", "tas", "nt", "act"];

  function placeSearch(form) {
    var box = document.getElementById("place-search");
    if (!box) return null;
    var list = document.getElementById("place-results");
    var status = document.getElementById("place-results-status");
    var finder = document.getElementById("place-finder");
    var picked = document.getElementById("place-picked");
    var pickedName = document.getElementById("place-picked-name");
    var pickedDetail = document.getElementById("place-picked-detail");
    var field = form.elements.namedItem("place");
    var timer = null;
    var asked = 0;

    function detail(e) {
      return [kindLabel(e[2]), [e[3], e[4]].filter(Boolean).join(" ")].filter(Boolean).join(", ");
    }

    function pick(id, name, text, quiet) {
      field.value = id;
      pickedName.textContent = name;
      pickedDetail.textContent = text;
      finder.hidden = true;
      picked.hidden = false;
      if (!quiet) picked.querySelector("button").focus();
    }

    function change() {
      field.value = "";
      picked.hidden = true;
      finder.hidden = false;
      box.focus();
    }

    function show(found, words) {
      clear(list);
      if (!found.length) {
        status.textContent = "No place with that name. Check the spelling, or try fewer words.";
        return;
      }
      found.slice(0, SHOWN).forEach(function (e) {
        var item = add(list, "li");
        var button = add(item, "button", "", "result");
        button.type = "button";
        add(button, "strong", e[1]);
        add(button, "span", detail(e));
        button.addEventListener("click", function () {
          pick(e[0], e[1], detail(e));
        });
        var map = add(item, "a", "Map", "map");
        map.href = "https://www.openstreetmap.org/?mlat=" + e[5] + "&mlon=" + e[6] + "#map=15/" + e[5] + "/" + e[6];
        map.target = "_blank";
        map.rel = "noopener noreferrer";
        map.setAttribute("aria-label", "Map of " + e[1]);
      });
      status.textContent =
        found.length > SHOWN ? "Showing " + SHOWN + " of " + found.length + " places. Type more of the name to narrow it down." : found.length === 1 ? "1 place found." : found.length + " places found.";
    }

    function search() {
      var words = searchWords(box.value);
      var mine = ++asked;
      if (!words.length) {
        clear(list);
        status.textContent = "";
        return;
      }
      // Fetch the file for the longest word of the name, the one with the
      // fewest places. A state or a postcode is only a filter.
      var nameWords = words.filter(function (w) {
        return STATES.indexOf(w) < 0 && !/^[0-9]{4}$/.test(w);
      });
      var keys = (nameWords.length ? nameWords : words)
        .slice()
        .sort(function (a, b) {
          return b.length - a.length;
        })
        .map(function (w) {
          return w.slice(0, 3);
        });
      status.textContent = "Searching...";
      searchFile(keys[0])
        .then(function (entries) {
          if (mine !== asked) return;
          show(rank(matches(entries, words), words), words);
        })
        .catch(function () {
          if (mine !== asked) return;
          clear(list);
          status.textContent = "We could not load the place search. Check your connection and try again.";
        });
    }

    box.addEventListener("input", function () {
      window.clearTimeout(timer);
      timer = window.setTimeout(search, 200);
    });
    picked.querySelector("button").addEventListener("click", change);

    return {
      // A place id from the app's link: shown as chosen, without a name.
      prefilled: function (id) {
        pick(id, "Your place", id, true);
      },
      reset: function () {
        field.value = "";
        box.value = "";
        clear(list);
        status.textContent = "";
        picked.hidden = true;
        finder.hidden = false;
      },
    };
  }

  function start() {
    var form = document.querySelector("form[data-kind]");
    if (!form) return;
    var kind = form.getAttribute("data-kind");

    // Fill in the place id when an app links here with ?place=ocdb_...
    var params = new URLSearchParams(window.location.search);
    var place = params.get("place");
    var placeField = form.elements.namedItem("place");
    var finder = placeSearch(form);
    var prefill = function () {
      if (finder) finder.reset();
      if (place && placeField && /^ocdb_[0-9A-HJKMNP-TV-Z]{26}$/.test(place)) {
        placeField.value = place;
        if (finder) finder.prefilled(place);
      }
    };
    prefill();

    var locate = document.getElementById("use-location");
    if (locate) {
      locate.addEventListener("click", function () {
        useMyLocation(form);
      });
    }

    var proof = form.elements.namedItem("proof_url");
    if (proof) {
      proof.addEventListener("change", function () {
        proof.value = webAddress(proof.value.trim());
      });
    }

    var statusSelect = form.elements.namedItem("status");
    var reopens = document.getElementById("reopens-field");
    var toggle = function () {
      if (!statusSelect || !reopens) return;
      reopens.hidden = statusSelect.value !== "temporarily_closed";
      form.elements.namedItem("reopens").required = !reopens.hidden;
    };
    if (statusSelect) statusSelect.addEventListener("change", toggle);
    toggle();

    // After a successful send the form is cleared. Put back the place id from
    // the link and hide the reopening date again.
    form.addEventListener("reset", function () {
      window.setTimeout(function () {
        prefill();
        toggle();
      }, 0);
    });

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      submit(form, kind);
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
