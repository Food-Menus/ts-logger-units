
export default async function handler(req, res) {
    try {
        if (req.method !== "POST") {
            return res.status(405).json({
                success: false,
                error: "Method not allowed"
            });
        }

        const gasUrl = "https://script.google.com/macros/s/AKfycbykgy5m641RiO2D3BnUXlHn8TCxF8je0mMRMB6pCLEnG5zb_ajkJGrFp9Lf-P2_3f8v/exec";

        const response = await fetch(gasUrl, {
            method: "POST",
            headers: {
                "Content-Type": "text/plain;charset=utf-8"
            },
            body: JSON.stringify(req.body),
            redirect: "follow"
        });

        const responseText = await response.text();

        let result;

        try {
            result = JSON.parse(responseText);
        } catch {
            throw new Error(
                "Invalid Google Apps Script response: " +
                responseText.substring(0, 300)
            );
        }

        return res.status(200).json(result);

    } catch (error) {
        console.error("API Error:", error);

        return res.status(500).json({
            success: false,
            error: error.message
        });
    }
}
