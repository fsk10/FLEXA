// News dialog shown at startup after a release with larger changes.
//
// To show it: set `enabled` to true, give `id` a new value (usually the
// version) and fill in `items`. A new id shows the dialog again to everyone,
// also to those who ticked "Visa inte igen" for an earlier one.
window.FLEXA_NEWS = {
  enabled: false,
  id: "1.0.0",
  title: "Nytt i FLEXA",
  intro: "",
  items: [],
};
