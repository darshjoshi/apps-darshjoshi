"""Job Search X-Ray: jobs from employers whose own job boards the browser cannot read."""

from typing import Annotated, Any, Dict, List, Optional

from fastapi import APIRouter, Depends, Query, Request
from pydantic import StringConstraints

from app.dependencies import verify_api_key
from app.services.job_feed import LAST_PAGE, feed

router = APIRouter(prefix="/job-finder", tags=["job-finder"], dependencies=[Depends(verify_api_key)])

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]


@router.get("/jobs")
async def find_jobs(
    request: Request,
    title: Annotated[List[Name], Query(min_length=1, max_length=2, description="The job title, then another name for it")],
    place: Annotated[List[Name], Query(max_length=2)] = [],
    days: Annotated[Optional[int], Query(ge=1, le=365)] = None,
    remote: bool = False,
    page: Annotated[int, Query(ge=1, le=LAST_PAGE)] = 1,
) -> Dict[str, Any]:
    """Jobs with this title, newest first, in the shape of the frontend's LiveJob."""
    # The host's proxy puts the visitor's address first. It is only counted, for one day, in memory.
    address = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
    visitor = address or (request.client.host if request.client else "")
    return await feed.search(title, place, days, remote, page, visitor)
