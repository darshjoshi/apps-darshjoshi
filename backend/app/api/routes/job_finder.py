"""Job Search X-Ray: jobs from employers whose own job boards the browser cannot read."""

from typing import Annotated, Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import StringConstraints

from app.dependencies import verify_api_key
from app.services.job_feed import feed

router = APIRouter(prefix="/job-finder", tags=["job-finder"], dependencies=[Depends(verify_api_key)])

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]


@router.get("/jobs")
async def find_jobs(
    request: Request,
    response: Response,
    title: Annotated[List[Name], Query(min_length=1, max_length=2, description="The job title, then another name for it")],
    place: Annotated[List[Name], Query(max_length=2)] = [],
    days: Annotated[Optional[int], Query(ge=1, le=365)] = None,
    remote: bool = False,
    after: Annotated[str, Query(max_length=6000, description="From the page before, to get the next jobs")] = "",
) -> Dict[str, Any]:
    """Employers' own listings with this title, recent ones first, in the shape of the frontend's LiveJob."""
    response.headers["Cache-Control"] = "no-store"
    # Only counted, for one day, in memory. Render's proxy sets the first header, and a visitor can fake the second.
    forwarded = request.headers.get("cf-connecting-ip") or request.headers.get("x-forwarded-for", "")
    address = forwarded.split(",")[0].strip()
    visitor = address or (request.client.host if request.client else "")
    try:
        return await feed.search(title, place, days, remote, after, visitor)
    except (ValueError, RecursionError):
        raise HTTPException(status_code=422, detail="`after` must come from the page before")
