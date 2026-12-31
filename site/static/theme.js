(function () {
  var root = document.documentElement;
  var button = document.querySelector("[data-theme-toggle]");
  if (!button) return;
  var media = window.matchMedia("(prefers-color-scheme: dark)");
  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  var transitionTimer = null;

  function effectiveTheme() {
    return root.dataset.theme || (media.matches ? "dark" : "light");
  }

  function updateButton() {
    var next = effectiveTheme() === "dark" ? "light" : "dark";
    button.setAttribute("aria-label", "Switch to " + next + " theme");
    button.setAttribute("title", "Switch to " + next + " theme");
  }

  function withThemeTransition(change) {
    if (reduceMotion.matches) {
      change();
      return;
    }
    root.classList.add("theme-transition");
    change();
    window.clearTimeout(transitionTimer);
    transitionTimer = window.setTimeout(function () {
      root.classList.remove("theme-transition");
    }, 400);
  }

  button.addEventListener("click", function () {
    var next = effectiveTheme() === "dark" ? "light" : "dark";
    withThemeTransition(function () {
      root.dataset.theme = next;
      try {
        localStorage.setItem("theme", next);
      } catch (e) {
        /* ignore storage failures (private mode) */
      }
      updateButton();
    });
  });

  if (media.addEventListener) {
    media.addEventListener("change", function () {
      withThemeTransition(updateButton);
    });
  }
  updateButton();
})();
