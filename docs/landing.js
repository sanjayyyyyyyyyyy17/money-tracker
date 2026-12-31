// The page shown first, before the lock or the first PIN. It holds no
// figures or names, so it can stay up while the app is locked.
function showLanding(hasVault) {
  $("landing").hidden = false;
  $("lock-view").hidden = true;
  $("landing-open").textContent = hasVault ? "Unlock" : "Set up a PIN";
}

function leaveLanding() {
  $("landing").hidden = true;
  $("lock-view").hidden = false;
}

$("landing-open").onclick = () => {
  leaveLanding();
  if (!$("setup").hidden) return $("setup-pin").focus();
  // A prompt is already up: the lock page offers the PIN next to it.
  if (faceRun) return;
  if ($("face-unlock").hidden) $("unlock-pin").focus();
  else autoFace(readVault().face);
};
