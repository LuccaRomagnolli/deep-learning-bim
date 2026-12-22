"""Testes ponta a ponta (E2E) da API FastAPI: inspeções, análise QC/SAHI, HITL e exportação BCF."""

from __future__ import annotations

import io
import json
import zipfile
from pathlib import Path

import httpx
import numpy as np
import pytest
from PIL import Image, ImageDraw

from services.api.app.core.config import settings
from services.api.app.core.db import configure_database, init_db
from services.api.app.main import create_app


def _make_sample_crack_png_bytes() -> bytes:
    rng = np.random.default_rng(42)
    arr = rng.integers(140, 175, size=(900, 900, 3), dtype=np.uint8)
    img = Image.fromarray(arr, mode="RGB")
    draw = ImageDraw.Draw(img)
    # Desenha uma trinca escura bem definida e uma mancha de umidade
    draw.line([(160, 120), (350, 340), (580, 620)], fill=(15, 15, 15), width=9)
    draw.ellipse([600, 140, 790, 340], fill=(70, 75, 80))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


@pytest.mark.asyncio
async def test_api_end_to_end_inspection_review_and_bcf(tmp_path: Path) -> None:
    db_path = tmp_path / "test_dlbim.db"
    settings.upload_dir = tmp_path / "uploads"
    configure_database(f"sqlite+aiosqlite:///{db_path}")
    await init_db()

    app = create_app()
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
        # 1. Health, Taxonomy e Model Info
        r_health = await client.get("/api/v1/health")
        assert r_health.status_code == 200
        assert r_health.json()["status"] == "ok"

        r_tax = await client.get("/api/v1/taxonomy")
        assert r_tax.status_code == 200
        assert len(r_tax.json()["classes"]) == 16

        r_model = await client.get("/api/v1/models/active")
        assert r_model.status_code == 200
        assert r_model.json()["license"] == "Apache-2.0"

        # 2. Criar Inspeção com vínculo IFC
        r_create = await client.post(
            "/api/v1/inspections",
            json={
                "title": "Vistoria Pilares Garagem",
                "site_id": "OBRA-SP-001",
                "ifc_project_id": "2O2Fr$t4X7Zf8NOew3FNr2",
                "ifc_model_name": "TorreA_Estrutural.ifc",
                "inspector_name": "Eng. Lucca",
            },
        )
        assert r_create.status_code == 201
        insp_id = r_create.json()["id"]

        # 3. Enviar Foto de Patologia vinculada a elemento IFC
        png_bytes = _make_sample_crack_png_bytes()
        ifc_guid = "3cUahvA8f8gP9xLkQ0mN1B"
        r_analyze = await client.post(
            f"/api/v1/inspections/{insp_id}/analyze",
            files={"file": ("pilar_p14.png", png_bytes, "image/png")},
            data={
                "ifc_element_guid": ifc_guid,
                "storey": "Subsolo 1",
                "space_name": "Pilar P14",
            },
        )
        assert r_analyze.status_code == 201
        analyzed = r_analyze.json()
        assert analyzed["ifc_element_guid"] == ifc_guid
        assert analyzed["qc_report"]["width"] == 900
        assert len(analyzed["findings"]) >= 1
        # Em modo diagnostic preview, achados devem exigir revisão humana obrigatória
        assert all(f["decision_zone"] == "needs_review" for f in analyzed["findings"])

        # 4. Revisão Humana (HITL) + Matriz GUT ABNT NBR 16747
        finding_id = analyzed["findings"][0]["id"]
        assert analyzed["findings"][0]["gut_score"] >= 1
        r_rev = await client.patch(
            f"/api/v1/findings/{finding_id}/review",
            json={
                "review_status": "reclassified",
                "corrected_class_code": "crack_structural",
                "reviewer_name": "Eng. Lucca",
                "reviewer_notes": "Trinca ativa 0.4mm em pilar de concreto armado.",
                "eligible_for_active_learning": True,
                "criticality_nbr16747": "critico",
                "pathology_origin": "endogena",
                "gut_gravity": 5,
                "gut_urgency": 5,
                "gut_tendency": 4,
                "recommended_action": "Escoramento preventivo e injeção de resina epóxi em 48h.",
            },
        )
        assert r_rev.status_code == 200
        rev_data = r_rev.json()
        assert rev_data["review_status"] == "reclassified"
        assert rev_data["corrected_class_code"] == "crack_structural"
        assert rev_data["criticality_nbr16747"] == "critico"
        assert rev_data["gut_score"] == 100
        assert rev_data["eligible_for_active_learning"] is True

        # 5. Exportar pacote BCF 2.1 (.bcfzip) e validar conteúdo XML + IFC GUID + GUT NBR 16747
        r_bcf = await client.get(f"/api/v1/inspections/{insp_id}/export/bcf")
        assert r_bcf.status_code == 200
        assert r_bcf.headers["content-type"] == "application/zip"

        with zipfile.ZipFile(io.BytesIO(r_bcf.content), mode="r") as zf:
            names = zf.namelist()
            assert "bcf.version" in names
            assert "inspection_summary.json" in names
            assert f"{finding_id}/markup.bcf" in names
            assert f"{finding_id}/viewpoint.bcfv" in names

            markup_xml = zf.read(f"{finding_id}/markup.bcf").decode("utf-8")
            assert "GUT 100" in markup_xml
            assert "ABNT NBR 16747" in markup_xml

            vp_xml = zf.read(f"{finding_id}/viewpoint.bcfv").decode("utf-8")
            assert ifc_guid in vp_xml

            summary = json.loads(zf.read("inspection_summary.json").decode("utf-8"))
            assert summary["standard"] == "ABNT NBR 16747"
            assert summary["site_id"] == "OBRA-SP-001"
            assert summary["topics_count"] >= 1
            assert summary["topics"][0]["gut"]["score"] == 100
