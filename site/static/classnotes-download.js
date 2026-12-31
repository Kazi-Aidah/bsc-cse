(function () {
  "use strict";

  var encoder = new TextEncoder();

  function ascii(text) {
    return encoder.encode(text);
  }

  async function loadImage(img) {
    var url = img.currentSrc || img.src;
    if (!url) throw new Error("Missing image source");
    var response = await fetch(url);
    if (!response.ok) throw new Error("Could not load " + url);
    var blob = await response.blob();
    var bytes = new Uint8Array(await blob.arrayBuffer());
    var bitmap = await createImageBitmap(blob);
    var width = bitmap.width;
    var height = bitmap.height;

    var isJpeg =
      (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) ||
      /jpe?g/i.test(blob.type || "");
    if (isJpeg) {
      bitmap.close();
      return { width: width, height: height, bytes: bytes };
    }

    var canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    var ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    var jpegBlob = await new Promise(function (resolve, reject) {
      canvas.toBlob(
        function (result) {
          if (result) resolve(result);
          else reject(new Error("Could not encode image"));
        },
        "image/jpeg",
        0.92,
      );
    });
    return {
      width: width,
      height: height,
      bytes: new Uint8Array(await jpegBlob.arrayBuffer()),
    };
  }

  function buildPdf(images) {
    var parts = [];
    var offset = 0;
    var offsets = [0];

    function push(chunk) {
      var bytes = typeof chunk === "string" ? ascii(chunk) : chunk;
      parts.push(bytes);
      offset += bytes.length;
      return bytes.length;
    }

    function startObject(id) {
      offsets[id] = offset;
      push(id + " 0 obj\n");
    }

    function endObject() {
      push("endobj\n");
    }

    // %PDF-1.4 + binary comment
    push(
      new Uint8Array([
        0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf,
        0xd3, 0x0a,
      ]),
    );

    var count = images.length;
    var totalObjects = 2 + count * 3;
    var pageIds = images.map(function (_, index) {
      return 5 + index * 3;
    });

    startObject(1);
    push("<< /Type /Catalog /Pages 2 0 R >>\n");
    endObject();

    startObject(2);
    push(
      "<< /Type /Pages /Kids [" +
        pageIds
          .map(function (id) {
            return id + " 0 R";
          })
          .join(" ") +
        "] /Count " +
        count +
        " >>\n",
    );
    endObject();

    images.forEach(function (image, index) {
      var imageId = 3 + index * 3;
      var contentId = 4 + index * 3;
      var pageId = 5 + index * 3;
      var maxSide = 841.89;
      var scale = maxSide / Math.max(image.width, image.height);
      var pageWidth = image.width * scale;
      var pageHeight = image.height * scale;

      startObject(imageId);
      push(
        "<< /Type /XObject /Subtype /Image /Width " +
          image.width +
          " /Height " +
          image.height +
          " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " +
          image.bytes.length +
          " >>\nstream\n",
      );
      push(image.bytes);
      push("\nendstream\n");
      endObject();

      var content =
        "q " +
        pageWidth.toFixed(2) +
        " 0 0 " +
        pageHeight.toFixed(2) +
        " 0 0 cm /Im0 Do Q\n";
      var contentBytes = ascii(content);
      startObject(contentId);
      push("<< /Length " + contentBytes.length + " >>\nstream\n");
      push(contentBytes);
      push("endstream\n");
      endObject();

      startObject(pageId);
      push(
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " +
          pageWidth.toFixed(2) +
          " " +
          pageHeight.toFixed(2) +
          "] /Resources << /XObject << /Im0 " +
          imageId +
          " 0 R >> >> /Contents " +
          contentId +
          " 0 R >>\n",
      );
      endObject();
    });

    var xrefOffset = offset;
    push("xref\n0 " + (totalObjects + 1) + "\n");
    push("0000000000 65535 f \n");
    for (var id = 1; id <= totalObjects; id++) {
      push(String(offsets[id] || 0).padStart(10, "0") + " 00000 n \n");
    }
    push(
      "trailer\n<< /Size " +
        (totalObjects + 1) +
        " /Root 1 0 R >>\nstartxref\n" +
        xrefOffset +
        "\n%%EOF\n",
    );

    return new Blob(parts, { type: "application/pdf" });
  }

  async function downloadPdf(button, status) {
    var filename = button.getAttribute("data-pdf-filename") || "ClassNotes.pdf";
    var article = button.closest("article") || document;
    var images = Array.prototype.slice.call(article.querySelectorAll("img"));
    if (!images.length) {
      status.textContent = "No images found in this file.";
      return;
    }

    var label = button.querySelector(".download-pdf-label");
    var originalLabel = label ? label.textContent : "";
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    if (label) label.textContent = "Preparing PDF…";

    try {
      var prepared = [];
      for (var i = 0; i < images.length; i++) {
        status.textContent = "Preparing image " + (i + 1) + " of " + images.length + "…";
        prepared.push(await loadImage(images[i]));
      }
      status.textContent = "Building PDF (" + prepared.length + " pages)…";
      var pdfBlob = buildPdf(prepared);
      var url = URL.createObjectURL(pdfBlob);
      var link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(function () {
        URL.revokeObjectURL(url);
      }, 15000);
      status.textContent = "Downloaded " + filename;
      if (label) label.textContent = originalLabel;
    } catch (error) {
      console.error(error);
      status.textContent = "Could not create the PDF. Please try again.";
      if (label) label.textContent = originalLabel;
    } finally {
      button.disabled = false;
      button.removeAttribute("aria-busy");
    }
  }

  function init() {
    var buttons = document.querySelectorAll("[data-download-pdf]");
    Array.prototype.forEach.call(buttons, function (button) {
      if (button.dataset.downloadBound === "true") return;
      button.dataset.downloadBound = "true";
      var actions = button.closest(".note-actions");
      var status = actions ? actions.querySelector(".download-pdf-status") : null;
      button.addEventListener("click", function () {
        downloadPdf(button, status || { textContent: "" });
      });
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
