(() => {
  let buttonAdded = false;



  function addDownloadButton() {
    if (buttonAdded) return;

    const button = document.getElementById("Pivot20-Tab3");
    if (button) {
      const element = button.parentElement;
      const currentButton = document.createElement("button");
      currentButton.textContent = "Download";
      currentButton.style.marginLeft = "10px";
      $("#root").append("<div id='my-dialog'> </div>");
      currentButton.onclick = DownloadContent;
      element.append(currentButton);
      document.body.append();
      buttonAdded = true;
      console.log("Download button added successfully");
      return true;
    }
    return false;
  }

  // Try immediately
  if (!addDownloadButton()) {
    // If not found, wait for DOM changes
    const observer = new MutationObserver((mutations) => {
      if (addDownloadButton()) {
        observer.disconnect(); // Stop observing once button is added
      }
    });

    // Start observing
    observer.observe(document.body, {
      childList: true,
      subtree: true,
    });

    // Stop observing after 10 seconds to prevent memory leaks
    setTimeout(() => {
      observer.disconnect();
      if (!buttonAdded) {
        console.log("Target element not found within timeout period");
      }
    }, 10000);
  }

  // Handle runtime messages
  chrome.runtime.onMessage.addListener((obj, sender, response) => {
    console.log("Message received:", obj);
    addDownloadButton();
  });
})();

function DownloadContent() {
  //console.log(getToken());
  console.log(buildDialogHTML());
  $("#my-dialog").html(buildDialogHTML());
  document.getElementById("formDialog").showModal();
}

function getToken() {
  return JSON.parse(localStorage.getItem("USER_DATA")).access_token;
}
function buildDialogHTML() {
  return $(`
    <style>
    .form-control{
    
      display: block;
      width: 100%;
      padding: 0.375rem 0.75rem;
      font-size: 1rem;
      line-height: 1.5;
      color: #212529;
      background-color: #fff;
      background-clip: padding-box;
      border: 1px solid #ced4da;
      border-radius: 0.25rem;
      transition: border-color .15s ease-in-out, box-shadow .15s ease-in-out;
     }
     .form-group{
  
      margin:1rem;

     }
    .custom-box {
      background: linear-gradient(135deg,#fff 0%, #04adcc 50%, #262e82 100%);
      color: white;
      padding: 1.5rem;
      margin: 0;
      border-radius: 12px 12px 0 0;
    }
      .button {
  display: inline-block;
  padding: 0.75rem 1.25rem;
  border-radius: 10rem;
  color: #fff;
  text-transform: uppercase;
  font-size: 1rem;
  letter-spacing: 0.15rem;
  transition: all 0.3s;
  position: relative;
  overflow: hidden;
  z-index: 1;
  outline:none;
  border:none;
}
.button:after {
  content: "";
  position: absolute;
  bottom: 0;
  left: 0;
  width: 100%;
  height: 100%;
  background-color: #262E82;
  border-radius: 10rem;
  z-index: -2;
}
.button:before {
  content: "";
  position: absolute;
  bottom: 0;
  left: 0;
  width: 0%;
  height: 100%;
  background-color: #04ADCC;
  transition: all 0.3s;
  border-radius: 10rem;
  z-index: -1;
}
.button:hover {
  color: #fff;
}
.button:hover:before {
  width: 100%;
}

    </style>
     <dialog id="formDialog" style="border: none; border-radius: 12px; padding: 0; box-shadow: 0 20px 50px rgba(0,0,0,0.3); max-width: 900px; width: 90%;">
           
                <div class="custom-box">
                    
                    <img width="200" src="https://www.arab-computers.com/wp-content/uploads/2024/06/Arab-Computers-CMYK_Horizontal-Logo-Coloured-copy.png" />
                   
                </div>
                <div style="padding: 1.5rem;">
                    <div class='form-group'>
                    <label for='direction'>Direction </label>
                    <select id='direction' class='form-control'>
                        <option value=''> All </option>
                        <option value='received'> Recived </option>
                        <option value='sent'> Submited </option>
                    </select>
                    </div>


                       <div class='form-group'>
                    <label for='status'>Status </label>
                    <select id='status' class='form-control'>
                        <option value='Valid' selected> Valid </option>
                        <option value='Invalid'> Invalid </option>
                        <option value='Rejected'> Rejected </option>
                        <option value='Submitted'> Submited </option>
                    </select>
                    </div>

                     <div class='form-group'>
                    <label for='documentType'>Document Type </label>
                    <select id='documentType' class='form-control'>
                        <option value='I'>Invoice </option>
                           <option value='D'>Debit Note </option>
                        <option value='C'>Credit Note </option>
                    

                    </select>
                    </div>

                    <div class="form-group">
                        <label> From Date <label>
                        <input class="form-control" type="date" id="fromDate" />

                    </div>

                      <div class="form-group">
                        <label> To Date <label>
                        <input class="form-control" type="date" id="toDate" />

                    </div>



                    <div id="app-status">
                    </div>

                </div>
                <div style="padding: 1rem 1.5rem 1.5rem; display: flex; gap: 1rem; justify-content: flex-end;">
                <button id="download-excel" class="button" > Download Excel </button>
                <button id="download-pdfs"  class="button"> Download PDF </button>
                    <button type="button" class="button" onclick="document.getElementById('formDialog').close()" >Cancel</button>
                </div>
          
        </dialog>
    
    `);
}
$(document).on("click", "#download-excel", async function () {
  let pageSize = 100;
  let currentPage = 1;
  let totalPages = 1;
  let exportedData = [];
  const token = getToken();
  let direction = $("#direction").val();
  let documentType = $("#documentType").val();
  let fromDate = $("#fromDate").val();
  let toDate = $("#toDate").val();
  let status = $("#status").val();
  for (let i = currentPage; i <= totalPages; i++) {
    console.log(i);
    const response = await fetch(
      `https://api-portal.invoicing.eta.gov.eg/api/v1/documents/search?Query=documentType=${documentType}&Status=${status}&direction=${direction}&IssueDateFrom=${fromDate}&IssueDateTo=${toDate}&Page=${i}&PageSize=${pageSize}`,
      {
        headers: {
          Authorization: "Bearer " + token,
        },
      }
    );

    const data = await response.json();
    totalPages = data.metadata.totalPages;
    const mappedData = data.result.map((a) => a.source);
    exportedData = [...exportedData, ...mappedData];
  }

  const ws = XLSX.utils.json_to_sheet(exportedData);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "all");

  XLSX.writeFile(wb, "invoices.xlsx");
  console.log("download");
});

$(document).on("click", "#download-pdfs", async function () {
  //

  let pageSize = 100;
  let currentPage = 1;
  let totalPages = 1;
  let exportedData = [];
  const token = getToken();
  let direction = $("#direction").val();
  let documentType = $("#documentType").val();
  let fromDate = $("#fromDate").val();
  let toDate = $("#toDate").val();
  let status = $("#status").val();
  for (let i = currentPage; i <= totalPages; i++) {
    console.log(i);
    const response = await fetch(
      `https://api-portal.invoicing.eta.gov.eg/api/v1/documents/search?Query=documentType=${documentType}&Status=${status}&direction=${direction}&IssueDateFrom=${fromDate}&IssueDateTo=${toDate}&Page=${i}&PageSize=${pageSize}`,
      {
        headers: {
          Authorization: "Bearer " + token,
        },
      }
    );

    const data = await response.json();
    totalPages = data.metadata.totalPages;
    exportedData = [...data.result.map((a) => a.id)];
  }

  downloadPDFsAsZip(exportedData, getToken(), "all_pdf.zip");
  //  document.getElementById("app-status").innerText = "";
  console.log(exportedData);
});

function jsonToMatrix(jsonData) {
  if (!jsonData.length) return [];
  const headers = [...new Set(jsonData.flatMap((obj) => Object.keys(obj)))];
  const matrix = [headers];
  jsonData.forEach((obj) => {
    const row = headers.map((key) => obj[key] ?? "");
    matrix.push(row);
  });

  return matrix;
}
async function downloadPDF(uuid, token) {
  try {
    const response = await fetch(
      `https://api-portal.invoicing.eta.gov.eg/api/v1/documents/${uuid}/pdf`,
      {
        headers: {
          Authorization: "Bearer " + token,
        },
      }
    );

    if (!response.ok) {
     
        "Failed to fetch PDF: " + response.status;
      throw new Error("Failed to fetch PDF: " + response.status);
    }

    // Get file as Blob
    const blob = await response.blob();

    // Create a temporary download link
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${uuid}.pdf`; // filename
    document.body.appendChild(a);
    a.click();

    // Clean up
    a.remove();
    window.URL.revokeObjectURL(url);

    console.log("PDF downloaded successfully!");
  } catch (error) {
    console.error("Error downloading PDF:", error);
    document.getElementById("app-status").innerText =
      "Error downloading PDF:" + error;
  }
}

async function downloadPDFsAsZip(uuids, token, zipFileName = "invoices.zip") {
  try {
    if (typeof JSZip === "undefined") {
      throw new Error(
        'JSZip not loaded. Please include: <script src="https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js"></script>'
      );
    }

    try {
      console.log(`Creating ZIP with ${uuids.length} PDFs...`);
      const zip = new JSZip();

      // Download all PDFs
      document.getElementById("")
      const downloadPromises = uuids.map(async (uuid, index) => {
        try {
          console.log(`Downloading ${index + 1}/${uuids.length}: ${uuid}`);

          const response = await fetch(
            `https://api-portal.invoicing.eta.gov.eg/api/v1/documents/${uuid}/pdf`,
            {
              headers: { Authorization: `Bearer ${token}` },
            }
          );

          if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
          }
         document.getElementById("app-status").innerText = `${index} - Successfully Fetched ${uuid}`

          const arrayBuffer = await response.arrayBuffer();

          if (arrayBuffer.byteLength === 0) {
            throw new Error("Empty file");
          }

          return { uuid, arrayBuffer, success: true };
        } catch (error) {
          console.error(`Failed ${uuid}:`, error.message);
          return { uuid, error: error.message, success: false };
        }
      });

      const results = await Promise.all(downloadPromises);
      const successful = results.filter((r) => r.success);
      const failed = results.filter((r) => !r.success);

      if (successful.length === 0) {
        throw new Error("No PDFs downloaded successfully");
      }

      // Add files to ZIP
      successful.forEach(({ uuid, arrayBuffer }) => {
        zip.file(`${uuid}.pdf`, arrayBuffer);
      });

      // Add summary
      const summary = `Download Summary
Date: ${new Date().toLocaleString()}
Total: ${uuids.length}
Success: ${successful.length}
Failed: ${failed.length}

${
  failed.length > 0
    ? "\nFailed:\n" + failed.map((f) => `${f.uuid}: ${f.error}`).join("\n")
    : ""
}`;

      zip.file("summary.txt", summary);

      // Generate ZIP
      const zipBlob = await zip.generateAsync({ type: "blob" });

      // Download
      const url = URL.createObjectURL(zipBlob);
      const a = document.createElement("a");
      a.href = url;
      a.download = zipFileName;
      a.click();
      URL.revokeObjectURL(url);

      console.log(
        `✓ ZIP downloaded: ${zipFileName} (${successful.length} files)`
      );

      return {
        success: true,
        total: uuids.length,
        downloaded: successful.length,
        failed: failed.length,
      };
    } catch (error) {
      console.error("ZIP creation failed:", error);
      return { success: false, error: error.message };
    }
  } catch (error) {
    console.error("An unexpected error occurred:", error);
  }
}
