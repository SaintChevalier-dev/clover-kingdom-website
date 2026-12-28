window.__errs = [];
window.addEventListener("error", function (event) { window.__errs.push(String(event.message)); });
var __oldError = console.error;
console.error = function () {
  window.__errs.push(Array.prototype.join.call(arguments, " "));
  return __oldError.apply(console, arguments);
};
