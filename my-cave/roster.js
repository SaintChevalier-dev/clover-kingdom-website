(function () {
  var data = JSON.parse(document.getElementById("roster-data").textContent);
  var list = document.getElementById("roster");
  data.seats.forEach(function (seat) {
    var item = document.createElement("li");
    var name = document.createElement("strong");
    name.textContent = seat.name;
    item.appendChild(name);
    item.appendChild(document.createTextNode(" — " + seat.lane));
    list.appendChild(item);
  });
})();
