export default async function handler(req, res) {
  try {
    if (req.method !== "POST") {
      return res.status(405).json({
        success: false,
        error: "Method not allowed"
      });
    }

    const gasUrl = "https://script.google.com/macros/s/AKfycbykgy5m641RiO2D3BnUXlHn8TCxF8je0mMRMB6pCLEnG5zb_ajkJGrFp9Lf-P2_3f8v/exec;"

    if (!gasUrl) {
      throw new Error("https://script.google.com/macros/s/AKfycbykgy5m641RiO2D3BnUXlHn8TCxF8je0mMRMB6pCLEnG5zb_ajkJGrFp9Lf-P2_3f8v/exec is not configured");
    }

    const requestData = typeof req.body === "string"
      ? JSON.parse(req.body)
      : req.body;

    const response = await fetch(gasUrl, {
      method: "POST",
      headers: {
        "Content-Type": "text/plain;charset=utf-8"
      },
      body: JSON.stringify(requestData),
      redirect: "follow"
    });

    const responseText = await response.text();

    let result;

    try {
      result = JSON.parse(responseText);
    } catch {
      throw new Error("Google Apps Script returned an invalid response");
    }

    return res.status(response.ok ? 200 : 502).json(result);

  } catch (error) {
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
}