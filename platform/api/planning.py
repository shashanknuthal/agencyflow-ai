"""Drafting providers have no database or delivery authority."""
from datetime import date, timedelta
from typing import Protocol

class Planner(Protocol):
    def draft(self, month: str, brand: str, guidelines: str, occasion: str) -> list[dict]: ...

class DemoPlanner:
    def draft(self, month, brand, guidelines, occasion):
        first=date.fromisoformat(month+"-01")
        theme=occasion or "monthly highlights"
        posts=[
            ("Reel","Open with a behind-the-scenes detail, then reveal the team preparing for "+theme+"."),
            ("Carousel","Show three ways to use a featured product. End with a question about "+theme+"."),
            ("Stories","Run a two-option audience poll tied to "+theme+". Follow up with the winning idea."),
            ("Recap","Collect three approved customer moments from "+theme+" and invite saves.")
        ]
        result=[]
        for i,(kind,brief) in enumerate(posts):
            publish=first+timedelta(days=3+7*i)
            result.append(dict(title=f"{brand} · {theme} · {kind}",brief=f"{brief}\nBrand direction: {guidelines}"[:2000],
                               publish=str(publish),due=str(publish-timedelta(days=7))))
        return result
