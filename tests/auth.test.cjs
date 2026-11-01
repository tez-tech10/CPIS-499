const { test } = require("node:test");
const assert = require("node:assert/strict");
const { initializeApp, deleteApp } = require("firebase/app");
const {
  getAuth,
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  signOut,
  signInWithEmailAndPassword,
  updatePassword,
  EmailAuthProvider,
  reauthenticateWithCredential,
  verifyBeforeUpdateEmail,
  sendEmailVerification,
  applyActionCode,
  reload,
} = require("firebase/auth");
test("signup, signout/in, verification, password and email changes on emulator", async () => {
  const app = initializeApp(
    { apiKey: "demo-key", projectId: "demo-yml" },
    "auth-test",
  );
  const auth = getAuth(app);
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  const email = "auth-" + Date.now() + "@example.test";
  try {
    let { user } = await createUserWithEmailAndPassword(
      auth,
      email,
      "InitialTest123!",
    );
    await sendEmailVerification(user);
    let response = await fetch(
      "http://127.0.0.1:9099/emulator/v1/projects/demo-yml/oobCodes",
    );
    let codes = (await response.json()).oobCodes;
    await applyActionCode(
      auth,
      codes.find(
        (code) => code.email === email && code.requestType === "VERIFY_EMAIL",
      ).oobCode,
    );
    await reload(user);
    assert.equal(user.emailVerified, true);
    await reauthenticateWithCredential(
      user,
      EmailAuthProvider.credential(email, "InitialTest123!"),
    );
    await updatePassword(user, "UpdatedTest123!");
    await signOut(auth);
    assert.equal(auth.currentUser, null);
    ({ user } = await signInWithEmailAndPassword(
      auth,
      email,
      "UpdatedTest123!",
    ));
    assert.equal(user.email, email);
    const newEmail = "new-" + email;
    await verifyBeforeUpdateEmail(user, newEmail);
    response = await fetch(
      "http://127.0.0.1:9099/emulator/v1/projects/demo-yml/oobCodes",
    );
    codes = (await response.json()).oobCodes;
    await applyActionCode(
      auth,
      codes.find(
        (code) =>
          code.requestType === "VERIFY_AND_CHANGE_EMAIL" &&
          code.newEmail === newEmail,
      ).oobCode,
    );
    await reload(user);
    assert.equal(user.email, newEmail);
  } finally {
    await deleteApp(app);
  }
});
