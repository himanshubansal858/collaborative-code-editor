export async function loadCurrentUser() {
  const response = await fetch("/api/me", { credentials: "include" });
  if (!response.ok) throw new Error("Could not check your sign-in status.");

  const data = await response.json();
  return data.user;
}

export async function signOut() {
  const response = await fetch("/auth/logout", {
    method: "POST",
    credentials: "include",
  });

  if (!response.ok) {
    const data = await response.json();
    throw new Error(data.error || "Could not sign out.");
  }
}
