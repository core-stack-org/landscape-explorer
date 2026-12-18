import locations from "../locations.json";

export default async function getStates() {
  try {
    const response = await fetch(`${process.env.REACT_APP_API_URL}/proposed_blocks/`, {
      method: "GET",
      headers: {
        "ngrok-skip-browser-warning": "1",
        "Content-Type": "application/json",
      },
    });
    if (!response.ok) {
      throw new Error(`proposed_blocks failed with HTTP ${response.status}`);
    }
    const data = await response.json();
    if (!Array.isArray(data) || data.length === 0) {
      throw new Error("proposed_blocks returned a non-array or empty response");
    }
    return data;
  } catch (err) {
    console.warn("Falling back to bundled locations.json:", err);
    return locations;
  }
}