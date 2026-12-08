"""Read-only regression for the benchmark evidence drawers. Run inside the Evaluation API."""
from api.routers import aggregation, video
from api.services.readonly_db_client import readonly_db
from api.services.website_versions import website_read

member = {"role": "viewer", "membership_tier": "plus"}
trial = {"role": "viewer", "membership_tier": "trial"}
scope = website_read.set(True)
try:
    records = readonly_db.raw_sql("""
        SELECT DISTINCT vr.brand_model, vr.system_version FROM video_results vr
        JOIN evaluation_publication_results ep ON ep.result_id = vr.id
        WHERE vr.case_id = '1002' AND vr.system_version IS NOT NULL
          AND vr.metadata->>'analysis_source' = 'mimo-split-v1'
          AND COALESCE(vr.metadata->>'status','') NOT IN ('failed','invalid')
          AND NOT COALESCE((vr.metadata->>'needs_review')::boolean,false)
        ORDER BY vr.brand_model, vr.system_version
    """).data
    assert len(records) >= 2
    params = {"case_id": "1002"}
    for side, record in zip("ab", records):
        params.update({f"{key}_{side}": value for key, value in record.items()})
    comparison = video.get_pk_cases(brand_models=','.join(record['brand_model'] for record in records[:2]),
                                    limit=50, current_user=member)
    assert comparison['total'] and comparison['data']
    acceptance = aggregation.get_vehicle_acceptance_completion(**records[0], current_user=member)
    assert acceptance['overall'] and acceptance['by_domain']
    pair = video.get_pk_detail(**params, current_user=member)
    for side, record in zip("ab", records):
        row = pair[side]
        assert row["brand_model"] == record["brand_model"] and row["case_id"] == "1002"
        expected = readonly_db.raw_sql("SELECT id FROM evaluation_scores WHERE result_id=%s", [row["id"]]).data
        assert sorted(str(item["id"]) for item in row["evaluation_scores"]) == sorted(str(item["id"]) for item in expected)
    assert video.get_pk_detail(**params, current_user=trial) == {"a": None, "b": None}
    scene = dict(brand_model="Freelander", system_version="OS5.1.0", function_domain="车控域",
                 task_detail="车窗开合控制", acceptance_tag="基础验收")
    cases = aggregation.get_vehicle_task_detail_cases(**scene, current_user=member)
    assert cases["total"] == len(cases["data"]) > 0
    for row in cases["data"]:
        assert row["brand_model"] == scene["brand_model"] and row["function_domain"] == scene["function_domain"]
        assert isinstance(row["evaluation_scores"], list)
        assert all(str(item["result_id"]) == str(row["id"]) for item in row["evaluation_scores"])
    assert aggregation.get_vehicle_task_detail_cases(**scene, current_user=trial)["data"] == []
    print(f"PASS: two case 1002 results, {cases['total']} Freelander window records, score linkage, trial restriction")
finally:
    website_read.reset(scope)
